//! Pull requests through the installed and signed-in GitHub CLI (`gh`).

use crate::error::AppError;
use crate::git::diff::FileDiff;
use crate::git::exec::{hidden_command, run_command, run_git, Mode, READ_TIMEOUT};
use crate::git::status::FileEntry;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

/// Combined result of a pull request's checks.
#[derive(Serialize, Debug, PartialEq, Clone, Copy)]
pub enum Checks {
    Pass,
    Fail,
    Pending,
    None,
}

/// Which pull requests to list.
#[derive(Deserialize, Debug, Clone, Copy)]
pub enum PrFilter {
    All,
    Mine,
    ReviewRequested,
}

/// Open or closed (closed includes merged) pull requests.
#[derive(Deserialize, Debug, Clone, Copy)]
pub enum PrState {
    Open,
    Closed,
}

/// A pull request label; `color` is hex without `#`, as GitHub gives it.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Label {
    pub name: String,
    pub color: String,
}

/// One commit of a pull request.
#[derive(Serialize, Debug, Clone)]
pub struct PrCommit {
    pub oid: String,
    pub subject: String,
    pub author: String,
    pub date: String,
}

/// One pull request. `state` is OPEN, CLOSED or MERGED; `created_at` is an ISO time.
#[derive(Serialize, Debug, Clone)]
pub struct Pr {
    pub number: u32,
    pub title: String,
    pub author: String,
    pub head: String,
    pub base: String,
    pub draft: bool,
    pub checks: Checks,
    pub review: String,
    pub url: String,
    pub labels: Vec<Label>,
    pub created_at: String,
    pub state: String,
    pub additions: u32,
    pub deletions: u32,
    pub changed_files: u32,
}

/// The two commits a pull request is compared between, the files it changes, and whether it merges.
/// `base_tip` is the base branch now; `merge` is a local trial merge of the PR into it.
/// `mergeable` (MERGEABLE, CONFLICTING, UNKNOWN) and `merge_state` (CLEAN, BLOCKED, BEHIND, DIRTY,
/// UNSTABLE, DRAFT, ...) are GitHub's own answer, empty when gh could not say.
#[derive(Serialize, Debug)]
pub struct PrFiles {
    pub base: String,
    pub head: String,
    pub files: Vec<FileEntry>,
    pub base_tip: String,
    pub merge: MergeCheck,
    pub mergeable: String,
    pub merge_state: String,
}

/// Reduces a `statusCheckRollup` list to one result: any failure, else any pending, else pass.
pub fn checks_rollup(items: &[Value]) -> Checks {
    if items.is_empty() {
        return Checks::None;
    }
    let text = |v: &Value, key: &str| v.get(key).and_then(Value::as_str).unwrap_or("").to_ascii_uppercase();
    let mut pending = false;
    for item in items {
        let (failed, waiting) = if item.get("state").is_some() {
            let state = text(item, "state");
            (matches!(state.as_str(), "FAILURE" | "ERROR"), matches!(state.as_str(), "PENDING" | "EXPECTED"))
        } else {
            let conclusion = text(item, "conclusion");
            (
                matches!(conclusion.as_str(), "FAILURE" | "CANCELLED" | "TIMED_OUT" | "ACTION_REQUIRED" | "STARTUP_FAILURE"),
                text(item, "status") != "COMPLETED",
            )
        };
        if failed {
            return Checks::Fail;
        }
        pending |= waiting;
    }
    if pending { Checks::Pending } else { Checks::Pass }
}

/// Parses `gh pr list --json` output.
pub fn parse_prs(json: &[u8]) -> Result<Vec<Pr>, AppError> {
    let list: Vec<Value> = serde_json::from_slice(json).map_err(|e| AppError::Refused(format!("unexpected gh output: {e}")))?;
    let text = |v: &Value, key: &str| v.get(key).and_then(Value::as_str).unwrap_or("").to_string();
    Ok(list
        .iter()
        .map(|v| Pr {
            number: v.get("number").and_then(Value::as_u64).unwrap_or(0) as u32,
            title: text(v, "title"),
            author: v.get("author").map(|a| text(a, "login")).unwrap_or_default(),
            head: text(v, "headRefName"),
            base: text(v, "baseRefName"),
            draft: v.get("isDraft").and_then(Value::as_bool).unwrap_or(false),
            checks: checks_rollup(v.get("statusCheckRollup").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[])),
            review: text(v, "reviewDecision"),
            url: text(v, "url"),
            labels: v
                .get("labels")
                .and_then(Value::as_array)
                .map(|ls| ls.iter().map(|l| Label { name: text(l, "name"), color: text(l, "color") }).collect())
                .unwrap_or_default(),
            created_at: text(v, "createdAt"),
            state: text(v, "state"),
            additions: count(v, "additions"),
            deletions: count(v, "deletions"),
            changed_files: count(v, "changedFiles"),
        })
        .collect())
}

fn count(v: &Value, key: &str) -> u32 {
    v.get(key).and_then(Value::as_u64).unwrap_or(0) as u32
}

/// Parses `gh pr view --json commits` output.
pub fn parse_pr_commits(json: &[u8]) -> Result<Vec<PrCommit>, AppError> {
    let bad = |e: String| AppError::Refused(format!("unexpected gh output: {e}"));
    let v: Value = serde_json::from_slice(json).map_err(|e| bad(e.to_string()))?;
    let list = v.get("commits").and_then(Value::as_array).ok_or_else(|| bad("no commits".into()))?;
    let text = |v: &Value, key: &str| v.get(key).and_then(Value::as_str).unwrap_or("").to_string();
    Ok(list
        .iter()
        .map(|c| PrCommit {
            oid: text(c, "oid"),
            subject: text(c, "messageHeadline"),
            author: c.get("authors").and_then(Value::as_array).and_then(|a| a.first()).map(|a| text(a, "login")).unwrap_or_default(),
            date: text(c, "committedDate"),
        })
        .collect())
}

/// Commits of one pull request, oldest first.
pub fn pr_commits(repo: &Path, number: u32) -> Result<Vec<PrCommit>, AppError> {
    parse_pr_commits(&run_gh(repo, &["pr", "view", &number.to_string(), "--json", "commits"])?)
}

/// One check run of a pull request. `bucket` is gh's summary: pass, fail, pending, skipping or cancel.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct CheckRun {
    pub name: String,
    pub state: String,
    pub bucket: String,
    pub link: Option<String>,
}

/// Parses `gh pr checks --json name,state,link,bucket` output; anything unreadable gives no runs.
pub fn parse_checks(json: &str) -> Vec<CheckRun> {
    let mut runs: Vec<CheckRun> = serde_json::from_str(json).unwrap_or_default();
    for r in &mut runs {
        r.link = r.link.take().filter(|l| !l.is_empty());
    }
    runs
}

/// Check runs of one pull request; a PR without checks gives an empty list.
pub fn pr_checks(repo: &Path, number: u32) -> Result<Vec<CheckRun>, AppError> {
    match run_gh(repo, &["pr", "checks", &number.to_string(), "--json", "name,state,link,bucket"]) {
        Ok(out) => Ok(parse_checks(&String::from_utf8_lossy(&out))),
        Err(AppError::Refused(msg)) if msg.contains("no checks reported") => Ok(Vec::new()),
        Err(e) => Err(e),
    }
}

/// Deletes the local refs Espalier fetched for one pull request.
pub fn drop_pr_refs(repo: &Path, number: u32) -> Result<(), AppError> {
    let out = run_git(repo, Mode::Read, &["for-each-ref", "--format=%(refname)", &format!("refs/espalier/pr/{number}/")], None)?;
    for name in String::from_utf8_lossy(&out).lines().filter(|l| !l.is_empty()) {
        run_git(repo, Mode::Write, &["update-ref", "-d", name], None)?;
    }
    Ok(())
}

/// Runs `gh` in the repository and returns stdout, turning its common failures into plain messages.
fn run_gh(repo: &Path, args: &[&str]) -> Result<Vec<u8>, AppError> {
    let mut cmd = hidden_command("gh");
    cmd.current_dir(repo).env("GH_PROMPT_DISABLED", "1").env("GH_NO_UPDATE_NOTIFIER", "1").env("NO_COLOR", "1").args(args);
    let (code, stdout, stderr) = run_command(cmd, None, READ_TIMEOUT)?;
    if code == 0 {
        return Ok(stdout);
    }
    Err(AppError::Refused(gh_error(&stderr)))
}

/// A plain message for a failed `gh` run. The remote check comes first: gh's "no GitHub remote"
/// message also tells you to run `gh auth login`.
fn gh_error(stderr: &str) -> String {
    let lower = stderr.to_lowercase();
    if lower.contains("no git remotes") || lower.contains("none of the git remotes") || lower.contains("not a git repository") {
        "This repository has no GitHub remote.".into()
    } else if lower.contains("auth login") || lower.contains("not logged") {
        "The GitHub CLI is signed out. Run `gh auth login` in a terminal.".into()
    } else {
        stderr.trim().to_string()
    }
}

/// Open or closed pull requests of the repository's GitHub remote.
pub fn list_prs(repo: &Path, filter: PrFilter, branch: Option<&str>, state: PrState) -> Result<Vec<Pr>, AppError> {
    let state = match state {
        PrState::Open => "open",
        PrState::Closed => "closed",
    };
    let mut args = vec![
        "pr", "list", "--state", state, "--limit", "100",
        "--json",
        "number,title,author,headRefName,baseRefName,isDraft,statusCheckRollup,reviewDecision,url,labels,createdAt,state,additions,deletions,changedFiles",
    ];
    match filter {
        PrFilter::All => {}
        PrFilter::Mine => args.extend(["--author", "@me"]),
        PrFilter::ReviewRequested => args.extend(["--search", "review-requested:@me"]),
    }
    if let Some(b) = branch {
        args.extend(["--head", b]);
    }
    parse_prs(&run_gh(repo, &args)?)
}

/// Fetches a pull request and its base branch, then lists the files it changes.
pub fn pr_files(repo: &Path, number: u32, base_branch: &str) -> Result<PrFiles, AppError> {
    let valid = run_git(repo, Mode::Read, &["check-ref-format", &format!("refs/heads/{base_branch}")], None).is_ok();
    if !valid || base_branch.starts_with('-') {
        return Err(AppError::Refused(format!("unexpected base branch name: {base_branch}")));
    }
    // shortcut: assumes the GitHub remote is called origin, read the remote from gh if that breaks
    let head_ref = format!("refs/espalier/pr/{number}/head");
    let base_ref = format!("refs/espalier/pr/{number}/base");
    let specs = [
        format!("+refs/pull/{number}/head:{head_ref}"),
        format!("+refs/heads/{base_branch}:{base_ref}"),
    ];
    run_git(repo, Mode::Write, &["fetch", "--no-tags", "--no-write-fetch-head", "origin", &specs[0], &specs[1]], None)?;
    let (base, files) = changed_files(repo, &base_ref, &head_ref)?;
    let (head, base_tip) = (rev(repo, &head_ref)?, rev(repo, &base_ref)?);
    let merge = merge_check(repo, &base_tip, &head)?;
    // github's view adds what a local merge cannot know (required reviews, checks); without it the local merge still shows
    let state = run_gh(repo, &["pr", "view", &number.to_string(), "--json", "mergeable,mergeStateStatus"])
        .ok()
        .and_then(|out| serde_json::from_slice::<Value>(&out).ok())
        .unwrap_or_default();
    let text = |key: &str| state.get(key).and_then(Value::as_str).unwrap_or("").to_string();
    Ok(PrFiles { base, head, files, base_tip, merge, mergeable: text("mergeable"), merge_state: text("mergeStateStatus") })
}

fn rev(repo: &Path, name: &str) -> Result<String, AppError> {
    let out = run_git(repo, Mode::Read, &["rev-parse", "--verify", "--end-of-options", &format!("{name}^{{commit}}")], None)?;
    Ok(String::from_utf8_lossy(&out).trim().to_string())
}

/// What merging `head` into `base` would give: the merged tree (conflicting files keep their
/// conflict markers) and the files that conflict.
#[derive(Serialize, Debug)]
pub struct MergeCheck {
    pub tree: String,
    pub conflicts: Vec<String>,
}

/// Merges `head` into `base` in memory, without touching any worktree or ref.
pub fn merge_check(repo: &Path, base: &str, head: &str) -> Result<MergeCheck, AppError> {
    let mut cmd = hidden_command("git");
    cmd.current_dir(repo)
        .env("LC_ALL", "C")
        .args(["--no-optional-locks", "merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", "--end-of-options", base, head]);
    let (code, stdout, stderr) = run_command(cmd, None, READ_TIMEOUT)?;
    // 0 is a clean merge, 1 a merge with conflicts; anything else failed
    if code != 0 && code != 1 {
        return Err(AppError::Git { args: "merge-tree".into(), stderr, code });
    }
    let text = String::from_utf8_lossy(&stdout);
    let mut parts = text.split('\0').filter(|p| !p.is_empty());
    let tree = parts.next().unwrap_or_default().to_string();
    let mut conflicts: Vec<String> = parts.map(str::to_string).collect();
    conflicts.dedup();
    Ok(MergeCheck { tree, conflicts })
}

/// Files changed between the merge base of `base` and `head`, and `head`; returns the merge base too.
pub fn changed_files(repo: &Path, base: &str, head: &str) -> Result<(String, Vec<FileEntry>), AppError> {
    let (base, head) = (rev(repo, base)?, rev(repo, head)?);
    let out = run_git(repo, Mode::Read, &["merge-base", &base, &head], None)?;
    let merge_base = String::from_utf8_lossy(&out).trim().to_string();
    let files = crate::git::log::diff_files(repo, &merge_base, &head)?;
    Ok((merge_base, files))
}

/// Both versions of a file between two commits (or trees, like a merge result). No block actions apply.
pub fn diff_between(repo: &Path, base: &str, head: &str, path: &str) -> Result<FileDiff, AppError> {
    let tree = |name: &str| -> Result<String, AppError> {
        let out = run_git(repo, Mode::Read, &["rev-parse", "--verify", "--end-of-options", &format!("{name}^{{tree}}")], None)?;
        Ok(String::from_utf8_lossy(&out).trim().to_string())
    };
    let (base, head) = (tree(base)?, tree(head)?);
    let blob = |commit: &str| run_git(repo, Mode::Read, &["cat-file", "blob", &format!("{commit}:{path}")], None).unwrap_or_default();
    Ok(FileDiff::from_bytes(blob(&base), blob(&head)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testutil::TempRepo;
    use serde_json::json;

    const LIST: &str = r#"[{"number":7,"title":"Add <b>thing</b>","author":{"login":"sam"},"headRefName":"feat/x","baseRefName":"main","isDraft":true,"reviewDecision":"REVIEW_REQUIRED","url":"https://github.com/o/r/pull/7","statusCheckRollup":[{"__typename":"CheckRun","status":"COMPLETED","conclusion":"SUCCESS"}]},
    {"number":8,"title":"t","author":null,"headRefName":"b","baseRefName":"main","isDraft":false,"reviewDecision":"","url":"https://github.com/o/r/pull/8","statusCheckRollup":[]}]"#;

    #[test]
    fn a_repo_without_a_github_remote_is_not_called_signed_out() {
        // gh's real message mentions `gh auth login` as well
        let text = gh_error("none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`");
        assert_eq!(text, "This repository has no GitHub remote.");
        assert!(gh_error("To get started with GitHub CLI, please run:  gh auth login").contains("signed out"));
        assert_eq!(gh_error("  other failure \n"), "other failure");
    }

    #[test]
    fn parse_checks_reads_gh_output() {
        let json = r#"[{"bucket":"pass","link":"https://safedep.io","name":"Supply chain scan","state":"SUCCESS"},{"bucket":"fail","link":"https://github.com/o/r/actions/runs/1/job/2","name":"build","state":"FAILURE"},{"bucket":"pass","link":"","name":"lint","state":"SUCCESS"}]"#;
        let runs = parse_checks(json);
        assert_eq!(runs.len(), 3);
        assert_eq!(runs[1], CheckRun { name: "build".into(), state: "FAILURE".into(), bucket: "fail".into(), link: Some("https://github.com/o/r/actions/runs/1/job/2".into()) });
        assert_eq!(runs.iter().filter(|r| r.bucket == "pass").count(), 2);
        assert_eq!(runs[2].link, None, "an empty link is no link");
    }

    #[test]
    fn parse_checks_empty() {
        assert!(parse_checks("[]").is_empty());
        assert!(parse_checks("").is_empty());
    }

    #[test]
    fn parses_pr_list() {
        let prs = parse_prs(LIST.as_bytes()).unwrap();
        assert_eq!(prs.len(), 2);
        assert_eq!(prs[0].number, 7);
        assert_eq!(prs[0].title, "Add <b>thing</b>");
        assert_eq!(prs[0].author, "sam");
        assert!(prs[0].draft);
        assert_eq!(prs[0].checks, Checks::Pass);
        assert_eq!(prs[1].author, "");
        assert_eq!(prs[1].checks, Checks::None);
        assert!(parse_prs(b"not json").is_err());
    }

    #[test]
    fn checks_rollup_rules() {
        let pass = json!({"__typename":"CheckRun","status":"COMPLETED","conclusion":"SUCCESS"});
        let skipped = json!({"__typename":"CheckRun","status":"COMPLETED","conclusion":"SKIPPED"});
        let running = json!({"__typename":"CheckRun","status":"IN_PROGRESS","conclusion":""});
        let failed = json!({"__typename":"CheckRun","status":"COMPLETED","conclusion":"FAILURE"});
        let ctx_pending = json!({"__typename":"StatusContext","state":"PENDING"});
        let ctx_error = json!({"__typename":"StatusContext","state":"ERROR"});
        assert_eq!(checks_rollup(&[]), Checks::None);
        assert_eq!(checks_rollup(&[pass.clone(), skipped]), Checks::Pass);
        assert_eq!(checks_rollup(&[pass.clone(), running.clone()]), Checks::Pending);
        assert_eq!(checks_rollup(&[running, failed]), Checks::Fail);
        assert_eq!(checks_rollup(&[pass.clone(), ctx_pending]), Checks::Pending);
        assert_eq!(checks_rollup(&[pass, ctx_error]), Checks::Fail);
    }

    #[test]
    fn pr_diff_uses_merge_base() {
        let repo = TempRepo::new();
        repo.write("shared.txt", b"base\n");
        repo.commit_all("base");
        repo.git(&["switch", "-q", "-c", "feature"]);
        repo.write("feature.txt", b"f\n");
        repo.commit_all("feature");
        repo.git(&["switch", "-q", "main"]);
        repo.write("later-on-main.txt", b"m\n");
        repo.commit_all("main moves on");
        let (base, files) = changed_files(repo.path(), "main", "feature").unwrap();
        let names: Vec<_> = files.iter().map(|f| (f.path.as_str(), f.code)).collect();
        assert_eq!(names, [("feature.txt", 'A')]);
        let d = diff_between(repo.path(), &base, "feature", "feature.txt").unwrap();
        assert_eq!((d.old.as_str(), d.new.as_str()), ("", "f\n"));
        assert!(d.hunks.is_empty());
    }

    #[test]
    fn parse_prs_reads_labels_dates_and_sizes() {
        let json = br#"[{"number":3,"title":"t","author":{"login":"a"},"headRefName":"h","baseRefName":"main","isDraft":false,"reviewDecision":"APPROVED","url":"u","statusCheckRollup":[],
            "labels":[{"name":"bug","color":"d73a4a"},{"name":"ui","color":"0e8a16"}],"createdAt":"2026-12-12T10:00:00Z","state":"MERGED","additions":120,"deletions":7,"changedFiles":4}]"#;
        let pr = &parse_prs(json).unwrap()[0];
        assert_eq!(pr.labels.iter().map(|l| (l.name.as_str(), l.color.as_str())).collect::<Vec<_>>(), [("bug", "d73a4a"), ("ui", "0e8a16")]);
        assert_eq!((pr.created_at.as_str(), pr.state.as_str()), ("2026-12-12T10:00:00Z", "MERGED"));
        assert_eq!((pr.additions, pr.deletions, pr.changed_files), (120, 7, 4));
        let old = &parse_prs(LIST.as_bytes()).unwrap()[1];
        assert!(old.labels.is_empty() && old.state.is_empty());
    }

    #[test]
    fn parse_pr_commits_reads_subject_and_author() {
        let json = br#"{"commits":[{"oid":"abc123","messageHeadline":"Fix the thing","committedDate":"2026-12-13T09:00:00Z","authors":[{"login":"sam","name":"Sam"}]},
            {"oid":"def456","messageHeadline":"Second","committedDate":"2026-12-13T10:00:00Z","authors":[]}]}"#;
        let c = parse_pr_commits(json).unwrap();
        assert_eq!(c.len(), 2);
        assert_eq!((c[0].oid.as_str(), c[0].subject.as_str(), c[0].author.as_str(), c[0].date.as_str()), ("abc123", "Fix the thing", "sam", "2026-12-13T09:00:00Z"));
        assert_eq!(c[1].author, "");
        assert!(parse_pr_commits(b"[]").is_err());
    }

    #[test]
    fn drop_pr_refs_removes_only_that_pr() {
        let repo = TempRepo::new();
        repo.write("a", b"1");
        repo.commit_all("first");
        for r in ["refs/espalier/pr/1/head", "refs/espalier/pr/1/base", "refs/espalier/pr/12/head"] {
            repo.git(&["update-ref", r, "HEAD"]);
        }
        drop_pr_refs(repo.path(), 1).unwrap();
        assert!(!repo.git_ok(&["rev-parse", "--verify", "-q", "refs/espalier/pr/1/head"]));
        assert!(!repo.git_ok(&["rev-parse", "--verify", "-q", "refs/espalier/pr/1/base"]));
        assert!(repo.git_ok(&["rev-parse", "--verify", "-q", "refs/espalier/pr/12/head"]));
    }

    #[test]
    fn merge_check_lists_conflicting_files_and_keeps_markers() {
        let repo = TempRepo::new();
        repo.write("a.txt", b"one\n");
        repo.write("b.txt", b"same\n");
        repo.commit_all("first");
        repo.git(&["branch", "pr"]);
        repo.write("a.txt", b"base side\n");
        repo.commit_all("base");
        let base = repo.git(&["rev-parse", "HEAD"]).trim().to_string();
        repo.git(&["switch", "-q", "pr"]);
        repo.write("a.txt", b"pr side\n");
        repo.write("c.txt", b"new\n");
        repo.commit_all("pr");
        let head = repo.git(&["rev-parse", "HEAD"]).trim().to_string();

        let check = merge_check(repo.path(), &base, &head).unwrap();
        assert_eq!(check.conflicts, vec!["a.txt".to_string()]);
        let merged = diff_between(repo.path(), &base, &check.tree, "a.txt").unwrap();
        let text = format!("{merged:?}");
        assert!(text.contains("<<<<<<<") && text.contains("pr side") && text.contains("base side"));

        // no conflict: an empty list
        let clean = merge_check(repo.path(), &base, &base).unwrap();
        assert!(clean.conflicts.is_empty());
    }
}

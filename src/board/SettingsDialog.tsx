/** Settings: theme, Changes card defaults, the editor command, the tray, login start, the hotkey, the "done?" alert
 * and background fetch. */
import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { detectEditors, editorTemplate, errorText, hotkeyError, setEditorTemplate } from "../api";
import { Button, Dialog, Select, Switch, toast, ToggleGroup, type ToggleOption } from "../ui/kit";
import { accelFrom } from "./hotkey";
import { changePrefs, loadPrefs, usePrefs } from "./prefs";
import type { Theme } from "../ui/theme";
import { useSettings, type Settings, SCROLLBACK } from "./settings";

const IDLE: Settings["idleMinutes"][] = [0, 2, 5, 10, 15];
const FETCH: Settings["fetchMinutes"][] = [0, 5, 15, 30];
const CUSTOM = "custom";

/** The three theme choices, shared by Settings and the top bar. */
export const THEMES: ToggleOption<Theme>[] = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

/** One setting: its name and a short explanation on the left, its control on the right. */
function Row({ name, help, children }: { name: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="set-row">
      <span>
        {name}
        {help && <small>{help}</small>}
      </span>
      {children}
    </div>
  );
}

/** Every change applies at once; the editor command is saved when the field is left. */
export function SettingsDialog({ theme, setTheme, onClose }: { theme: Theme; setTheme: (t: Theme) => void; onClose: () => void }) {
  const [s, change] = useSettings();
  const [found, setFound] = useState<string[]>([]);
  const [template, setTemplate] = useState(editorTemplate());

  useEffect(() => {
    detectEditors().then((list) => {
      setFound(list);
      if (!editorTemplate() && list[0]) {
        setTemplate(list[0]);
        setEditorTemplate(list[0]);
      }
    });
  }, []);

  const prefs = usePrefs();
  const [recording, setRecording] = useState(false);
  const [keyProblem, setKeyProblem] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  // the tray can pause alerts or change login start while this is open: read the prefs fresh, and any start-up hotkey problem
  useEffect(() => {
    void loadPrefs();
    hotkeyError().then(setKeyProblem, () => {});
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  /** Saves a pref; a refusal shows as a toast with its reason. */
  const save = (patch: Parameters<typeof changePrefs>[0]) =>
    changePrefs(patch).catch((e) => toast.fail("Setting not changed", errorText(e)));

  // while recording, the next shortcut-like key press becomes the hotkey; Esc stops without a change
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") return setRecording(false);
      const accel = accelFrom(e);
      if (!accel) return;
      setRecording(false);
      changePrefs({ hotkey: accel }).then(() => setKeyProblem(null), (err) => setKeyProblem(errorText(err)));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording]);

  const paused = prefs?.paused_until && prefs.paused_until > now ? new Date(prefs.paused_until) : null;

  const saveTemplate = (t: string) => {
    setTemplate(t);
    setEditorTemplate(t.trim());
  };

  return (
    <Dialog title="Settings" open onClose={onClose} size="md">
      <div className="settings">
        <div className="set-h">Appearance</div>
        <Row name="Theme" help="System follows your Windows setting">
          <ToggleGroup label="Theme" value={theme} onChange={setTheme} options={THEMES} />
        </Row>

        <div className="set-h">Changes cards</div>
        <Row name="Show line counts" help="How many lines were added and removed, beside each file">
          <Switch label="Show line counts" checked={s.counts} onChange={(v) => change({ counts: v })} />
        </Row>
        <Row name="Show folders as a tree" help="For new cards; each card can still switch">
          <Switch label="Show folders as a tree" checked={s.treeByDefault} onChange={(v) => change({ treeByDefault: v })} />
        </Row>
        <Row name="Always show file buttons" help="Open, discard and stage on every row, not only on hover">
          <Switch label="Always show file buttons" checked={s.alwaysShowButtons} onChange={(v) => change({ alwaysShowButtons: v })} />
        </Row>

        <div className="set-h">Board</div>
        <Row name="Ask before closing a card" help="Closed cards can also come back with Ctrl+Z">
          <Switch label="Ask before closing a card" checked={s.confirmClose} onChange={(v) => change({ confirmClose: v })} />
        </Row>

        <div className="set-h">Terminals</div>
        <Row name="Lines of history" help="How far back you can scroll. More lines use more memory in every open terminal.">
          <Select
            label="Lines of history"
            value={String(s.scrollback)}
            onChange={(v) => change({ scrollback: Number(v) as Settings["scrollback"] })}
            options={SCROLLBACK.map((n) => ({ value: String(n), label: n === 1000 ? "1,000 (least memory)" : `${n.toLocaleString("en-US")} (more memory)` }))}
          />
        </Row>

        <div className="set-h">Editor</div>
        <Row name="Open files with" help="Editors found on this computer">
          <Select
            label="Open files with"
            value={found.includes(template) ? template : CUSTOM}
            onChange={(v) => v !== CUSTOM && saveTemplate(v)}
            options={[...found.map((t) => ({ value: t, label: t.split(" ")[0] })), { value: CUSTOM, label: "Custom command" }]}
          />
        </Row>
        <label className="field">
          <span>Editor command (use {"{file}"} for the file path)</span>
          <input className="input" value={template} placeholder="code -g {file}" onChange={(e) => setTemplate(e.target.value)} onBlur={(e) => saveTemplate(e.target.value)} />
        </label>

        <div className="set-h">Tray and startup</div>
        <Row name="Keep running in the tray when closed" help="Espalier keeps watching your repo groups; quit from the tray menu">
          <Switch label="Keep running in the tray when closed" checked={prefs?.close_to_tray ?? true} onChange={(v) => void save({ close_to_tray: v })} />
        </Row>
        <Row name="Start when I log in" help="Starts in the tray, so alerts work before you open it">
          <Switch label="Start when I log in" checked={prefs?.start_at_login ?? false} onChange={(v) => void save({ start_at_login: v })} />
        </Row>
        <Row name="Show Espalier from anywhere" help={recording ? "Press the new keys, or Esc to keep the old ones" : "A key combination that works in every app"}>
          <span className="hotkey">
            <kbd className="kbd">{recording ? "Press keys…" : prefs?.hotkey ?? "…"}</kbd>
            <Button size="sm" disabled={!prefs} onClick={() => setRecording(!recording)}>{recording ? "Cancel" : "Change…"}</Button>
          </span>
        </Row>
        {keyProblem && <p className="set-problem" role="alert">{keyProblem}</p>}

        <div className="set-h">Agents</div>
        <Row name="Done alerts" help={paused ? `Paused until ${paused.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "On"}>
          {paused
            ? <Button size="sm" onClick={() => void save({ paused_until: null })}>Resume alerts</Button>
            : <Button size="sm" disabled={!prefs} onClick={() => void save({ paused_until: Date.now() + 3_600_000 })}>Pause for 1 hour</Button>}
        </Row>
        <Row name="Tell me when an agent has stopped changing files for" help="Shows “Done?” on its card and sends one notification">
          <Select
            label="Quiet time before the done alert"
            value={String(s.idleMinutes)}
            onChange={(v) => void save({ idle_minutes: Number(v) })}
            options={IDLE.map((m) => ({ value: String(m), label: m ? `${m} minutes` : "Never" }))}
          />
        </Row>
        <Row name="Check for new commits" help="Fetches every repository on the board in the background">
          <Select
            label="Background fetch"
            value={String(s.fetchMinutes)}
            onChange={(v) => change({ fetchMinutes: Number(v) as Settings["fetchMinutes"] })}
            options={FETCH.map((m) => ({ value: String(m), label: m ? `Every ${m} minutes` : "Never" }))}
          />
        </Row>
      </div>
    </Dialog>
  );
}

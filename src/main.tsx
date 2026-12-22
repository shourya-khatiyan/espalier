import { createRoot } from "react-dom/client";
import App from "./App";
import "@xyflow/react/dist/style.css";
import "./styles.css";
import "./theme.css";
import "./ui/kit/kit.css";

// webview zoom is on only so a touchpad pinch reaches the page (as ctrl+wheel); the page itself never zooms,
// the board does that
addEventListener("wheel", (e) => e.ctrlKey && e.preventDefault(), { passive: false });
addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && ["=", "+", "-", "_", "0"].includes(e.key)) e.preventDefault();
});
createRoot(document.getElementById("root")!).render(<App />);

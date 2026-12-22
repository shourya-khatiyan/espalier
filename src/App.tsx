import { Board } from "./board/Board";
import { Sprite } from "./ui/Icon";
import { ConfirmHost, NameHost, Toaster } from "./ui/kit";
import { useTheme } from "./ui/theme";

/** The app: the icon sprite, the theme on <html>, the board, and the hosts for confirm boxes and toasts. */
export default function App() {
  const [theme, choice, setTheme] = useTheme();
  return (
    <>
      <Sprite />
      <Board theme={theme} choice={choice} setTheme={setTheme} />
      <ConfirmHost />
      <NameHost />
      <Toaster theme={theme} />
    </>
  );
}

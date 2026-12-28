import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { RootLayout } from "./layouts/root-layout";
import { Home } from "./screens/home";
import { NewSession } from "./screens/new-session";
import { Session } from "./screens/session";

const router = createMemoryRouter([
  {
    path: '/',
    element: <RootLayout />,
    children: [
      {index: true, element: <Home />},
      {path: "sessions/new", element: <NewSession />},
      {path: "sessions/:id", element: <Session />},
    ]
  }
])
function App() {
  return <RouterProvider router={router}/>
}

const MAX_WAIT_FOR_THEME_MS = 150;

const renderer = await createCliRenderer({
  targetFps: 60,
  exitOnCtrlC: false,
  // A click on the conversation would otherwise take the keyboard from the
  // text box. Each screen says itself what has the focus.
  autoFocus: false,
});
// Most terminals answer at once, which saves a flash of the wrong theme
await renderer.waitForThemeMode(MAX_WAIT_FOR_THEME_MS);
createRoot(renderer).render(<App />);

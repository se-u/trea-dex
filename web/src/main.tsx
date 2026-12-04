import "./polyfills";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./index.css";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { AppProviders } from "./components/layout/AppProviders";

export function Root() {
  return (
    <AppProviders>
      <App />
    </AppProviders>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(<Root />);

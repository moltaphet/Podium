import { useState } from "react";
import type { Wallet } from "./lib/genlayer";
import { CONTRACT, EXPLORER, NETWORK } from "./lib/genlayer";
import { short } from "./lib/format";
import { href, useRoute } from "./lib/route";
import Home from "./pages/Home";
import EventPage from "./pages/EventPage";
import NewEvent from "./pages/NewEvent";

export default function App() {
  const route = useRoute();
  const [wallet, setWallet] = useState<Wallet | null>(null);

  return (
    <>
      <header className="top">
        <a className="wordmark" href={href.home}><span className="mark" aria-hidden="true"><i /><i /><i /></span>Podium</a>
        <nav className="nav" aria-label="Main">
          <a href={href.home} aria-current={route.page === "home" ? "page" : undefined}>Events</a>
          <a href={href.open} aria-current={route.page === "new" ? "page" : undefined}>Run a hackathon</a>
          <span className="net">{wallet ? short(wallet.address) : `GenLayer ${NETWORK}`}</span>
        </nav>
      </header>

      {route.page === "home" && <Home />}
      {route.page === "event" && <EventPage key={route.id} id={route.id} wallet={wallet} onWallet={setWallet} />}
      {route.page === "new" && <NewEvent wallet={wallet} onWallet={setWallet} />}

      <footer className="foot">
        <p>
          Contract <a href={`${EXPLORER}/address/${CONTRACT}`} target="_blank" rel="noreferrer">{short(CONTRACT ?? "0x")}</a> on
          GenLayer {NETWORK}, GenVM v0.4. Test GEN only. <a href="https://github.com/moltaphet/Podium" target="_blank" rel="noreferrer">Source</a>
        </p>
      </footer>
    </>
  );
}

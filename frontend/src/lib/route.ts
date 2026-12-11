// Hash routes, so the app works on any static host with no rewrites.
//   #/           home: the podium and the events
//   #/event/3    one event
//   #/new        open an event

import { useEffect, useState } from "react";

export type Route = { page: "home" } | { page: "event"; id: number } | { page: "new" };

function parse(hash: string): Route {
  const path = hash.replace(/^#/, "") || "/";
  const m = path.match(/^\/event\/(\d+)$/);
  if (m) return { page: "event", id: Number(m[1]) };
  if (path === "/new") return { page: "new" };
  return { page: "home" };
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => { setRoute(parse(window.location.hash)); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export const href = {
  home: "#/",
  event: (id: number) => `#/event/${id}`,
  open: "#/new",
};

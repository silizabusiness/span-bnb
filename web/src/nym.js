import { setupMixTunnel, mixFetch } from "@nymproject/mix-fetch";

let ready = null;
export function joinMixnet() {
  if (!ready) ready = setupMixTunnel();
  return ready;
}
export { mixFetch };

export async function echoIp(fetcher) {
  const r = await fetcher("https://api.ipify.org?format=json");
  const j = await r.json();
  return j.ip;
}

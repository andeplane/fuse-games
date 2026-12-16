import { REGULARS, type Regular } from "./regulars";

type Numeric = (code: string, ...params: string[]) => void;

export function sendWelcome(
  numeric: Numeric,
  host: string,
  network: { name: string },
  selfPrefix: string,
  channels: ReadonlyMap<string, unknown>,
) {
  numeric("001", `Welcome to the ${network.name} IRC Network ${selfPrefix}`);
  numeric("002", `Your host is ${host}, running version fuseos-ircd-1.0`);
  numeric("003", "This server was created Sat Sep 1 2001 at 12:00:00 CET");
  numeric("004", host, "fuseos-ircd-1.0", "iowx", "biklmnopstv");
  numeric(
    "005",
    "PREFIX=(ov)@+",
    "CHANTYPES=#&",
    "CHANMODES=b,k,l,imnpst",
    `NETWORK=${network.name.replace(/\s+/g, "")}`,
    "are supported by this server",
  );
  numeric(
    "251",
    `There are ${REGULARS.length + 1} users and 4321 invisible on 12 servers`,
  );
  numeric("254", String(channels.size), "channels formed");
}
export function describeRegular(
  numeric: Numeric,
  regular: Regular,
  host: string,
  random: () => number,
) {
  numeric(
    "311",
    regular.nick,
    regular.user,
    regular.host,
    "*",
    regular.realName,
  );
  const channels = regular.channels
    .map((c) => `${regular.prefix}${c}`)
    .join(" ");
  numeric("319", regular.nick, channels);
  numeric("312", regular.nick, host, "FuseOS simulated server");
  if (regular.away) numeric("301", regular.nick, regular.away);
  numeric(
    "317",
    regular.nick,
    String(Math.floor(random() * 900)),
    "1099000000",
    "seconds idle, signon time",
  );
}

// Where the real recordings are on the owner's machine. They are open in
// running servers: a test reads the files, or links to them from a folder of
// its own, and never loads or writes the folders themselves.
import { homedir } from "node:os";
import { join } from "node:path";

export const LIBRARY = process.env.YELLING_AT_ROBOTS_LIBRARY ?? "/home/jshlyd/sbox/yellingatrobots";
/** Episode 29 as downloaded, and as podio prepared it. */
export const EP29 = join(homedir(), "creative/yellingatrobots/ep29");
export const EP29_PREP = join(EP29, "yarpod/prep");
/** Episode 30: two parts, with screen shares. Part 1 is whole. */
export const EP30 = join(LIBRARY, "ep30");
/** Episode 31: in part 1 Riverside gave Josh two files. */
export const EP31 = join(homedir(), "creative/yellingatrobots/ep31");

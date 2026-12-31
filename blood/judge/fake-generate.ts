// The tests install their own codex. Before that, only its interpreter exists.
import { mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "yarpod-generate-"));
symlinkSync(process.execPath, join(home, "node"));
process.env.PATH = home;
process.env.HOME = home;
process.env.XDG_CONFIG_HOME = home;
delete process.env.CODEX_HOME;
delete process.env.COMFY_CLOUD_API_KEY;

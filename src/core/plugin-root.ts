const PLUGIN_MANIFEST = ".claude-plugin/plugin.json";

const ancestorsOf = (dir: string): string[] => {
  if (dir === "") return [""];
  const parent = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
  return [dir, ...ancestorsOf(parent)];
};

const joined = (dir: string, file: string): string => (dir === "" ? file : `${dir}/${file}`);

export const pluginRootOf = (files: readonly string[], skillDir: string): string => {
  const listed = new Set(files);
  return ancestorsOf(skillDir).find((dir) => listed.has(joined(dir, PLUGIN_MANIFEST))) ?? "";
};

export const underRoot = (root: string, relative: string): string => joined(root, relative);

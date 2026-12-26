import { existsSync, readFileSync, writeFileSync } from "node:fs";
// A standalone site checkout uses the last generated catalog.
const root = "../silicon-studio/extensions/silicon-studio/lessons/";
if (!existsSync(root + "catalog.json")) process.exit(0);
const tasks = JSON.parse(readFileSync(root + "catalog.json")).map(
  ({ id, title, chapter, chapterTitle, objective, goalText, rtl }) => {
    const brief = readFileSync(root + id + "/LESSON.md", "utf8");
    return {
      id,
      title,
      chapter,
      chapterTitle,
      objective,
      goalText,
      rtl,
      brief: brief
        .split("## Brief")[1]
        .split("## Steps")[0]
        .trim()
        .replace(/\*\*|`/g, ""),
    };
  },
);
writeFileSync(
  "src/app/learn/tasks.json",
  JSON.stringify(tasks, null, 2) + "\n",
);

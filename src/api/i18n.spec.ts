import * as fs from "fs";
import { createRequire } from "module";
import * as path from "path";
import { describe, expect, it } from "vitest";

// Handlebars is not a dependency of this package: it is the library's own template engine,
// so the spec loads the copy the library resolves.
const libraryRequire = createRequire(require.resolve("@carlonicora/nestjs-neo4jsonapi"));
const Handlebars = libraryRequire("handlebars") as typeof import("handlebars");

const root = path.resolve(__dirname, "../..");
const locales = ["en", "it"];
const templates = ["taskAssigned", "taskCompleted", "taskCommented"];
const expectedKeys = [
  "notification.task_assigned.title",
  "notification.task_assigned.message",
  "notification.task_completed.title",
  "notification.task_completed.message",
  "notification.task_commented_on.title",
  "notification.task_commented_on.message",
  "notification.unknown_actor",
  "email.taskAssigned.subject",
  "email.taskCompleted.subject",
  "email.taskCommented.subject",
];

function leaves(value: unknown, prefix = ""): Record<string, string> {
  if (typeof value === "string") return { [prefix]: value };
  return Object.entries(value as Record<string, unknown>).reduce(
    (acc, [key, child]) => ({ ...acc, ...leaves(child, prefix ? `${prefix}.${key}` : key) }),
    {} as Record<string, string>,
  );
}

describe("API translations", () => {
  it.each(locales)("%s/todos.json has exactly the todos keys, with {task} and {actor} in every text", (locale) => {
    const file = path.join(root, "i18n", locale, "todos.json");
    const keys = leaves(JSON.parse(fs.readFileSync(file, "utf8")));

    expect(Object.keys(keys).sort()).toEqual([...expectedKeys].sort());
    for (const [key, text] of Object.entries(keys)) {
      if (key.endsWith(".message") || key.endsWith(".subject")) {
        expect(text).toContain("{task}");
        expect(text).toContain("{actor}");
      }
    }
  });
});

describe("email templates", () => {
  Handlebars.registerPartial("header", "");
  Handlebars.registerPartial("footer", "");
  const allowedColours = ["#111827", "#374151", "#6b7280", "#ffffff"];

  for (const locale of locales) {
    for (const template of templates) {
      it(`${locale}/${template}.hbs compiles and prints the subject, actor, task and link`, () => {
        const file = path.join(root, "templates", "email", locale, `${template}.hbs`);
        expect(fs.existsSync(file)).toBe(true);
        const source = fs.readFileSync(file, "utf8");

        const html = Handlebars.compile(source)({
          subject: "S",
          name: "N",
          actorName: "A",
          taskName: "T",
          taskLink: "https://l",
        });

        expect(html).toContain("<title>S</title>");
        expect(html).toContain("A");
        expect(html).toContain("T");
        expect(html.split("https://l").length - 1).toBe(2);
        expect(source).not.toContain("userLink");
        expect(source).not.toContain("360");
        const colours = source.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
        for (const colour of colours) expect(allowedColours).toContain(colour.toLowerCase());
      });
    }
  }
});

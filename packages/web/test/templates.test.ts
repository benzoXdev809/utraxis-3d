import { describe, expect, it } from "vitest";
import { defaultProject, parseProject } from "@/lib/project";
import { fromTemplate, TEMPLATES } from "@/lib/templates";

const same = (text: string) => text;

describe("ready models", () => {
  it.each(TEMPLATES.map((template) => template.id))("%s is a project that survives a save and a reload", (id) => {
    const made = fromTemplate(id, defaultProject, same);
    expect(parseProject(JSON.parse(JSON.stringify(made)))).toEqual(made);
  });

  it("keeps the scene and changes the object", () => {
    const current = { ...defaultProject, bgColor: "#123456", toneMapping: "filmic" as const, text: "mine" };
    const made = fromTemplate("keyring", current, same);
    expect(made.bgColor).toBe("#123456");
    expect(made.toneMapping).toBe("filmic");
    expect(made.text).toBe("ALEX");
    // The colors of the starting text do not carry over to another text
    expect(made.partStyles.text).toEqual({});
  });

  it("words the written models in the language of the editor", () => {
    expect(fromTemplate("stencil", defaultProject, () => "OUVERT").text).toBe("OUVERT");
  });
});

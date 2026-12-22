"use client";

import { configureTodosUi, type TaskLinkPickerProps } from "@carlonicora/nja-todos/web";
import { Button, Input } from "@carlonicora/nextjs-jsonapi/components";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type { ProjectInterface } from "@/features/project/data/ProjectInterface";
import { ProjectService } from "@/features/project/data/ProjectService";

function LinkPicker({ value, relationships, disabled, onChange }: TaskLinkPickerProps) {
  const t = useTranslations();
  const [search, setSearch] = useState("");
  const [projects, setProjects] = useState<ProjectInterface[]>([]);
  const mayPickProject = !disabled && relationships.some((relationship) => relationship.key === "project");

  useEffect(() => {
    let current = true;
    if (!search || !mayPickProject) setProjects([]);
    else void ProjectService.findMany({ search }).then((found) => current && setProjects(found));
    return () => {
      current = false;
    };
  }, [search, mayPickProject]);

  const pick = (project: ProjectInterface) => {
    // The project link is a "one" link, so a new choice replaces the old one.
    onChange({ ...value, project: [{ id: project.id, name: project.name }] });
    setSearch("");
  };

  return (
    <div className="flex flex-col gap-y-2">
      {relationships.map(({ key }) =>
        (value[key] ?? []).map((link) => (
          <Button
            key={`${key}-${link.id}`}
            variant="outline"
            disabled={disabled}
            onClick={() => onChange({ ...value, [key]: value[key].filter(({ id }) => id !== link.id) })}
          >
            {link.name} ×
          </Button>
        )),
      )}
      {mayPickProject && (
        <Input
          value={search}
          placeholder={t("entities.projects", { count: 1 })}
          onChange={(event) => setSearch(event.target.value)}
        />
      )}
      {projects.map((project) => (
        <Button key={project.id} variant="ghost" onClick={() => pick(project)}>
          {project.name}
        </Button>
      ))}
    </div>
  );
}

configureTodosUi({ linkPicker: LinkPicker });

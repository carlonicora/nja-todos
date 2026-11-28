"use client";

import { EntitySelector } from "@carlonicora/nextjs-jsonapi/components";
import { Modules } from "@carlonicora/nextjs-jsonapi/core";
import type { TaskRelationshipSelectorProps } from "@carlonicora/nja-todos/web";
import { useTranslations } from "next-intl";
import type { ProjectInterface } from "@/features/project/data/ProjectInterface";
import { ProjectService } from "@/features/project/data/ProjectService";

export function ProjectTaskSelector({ form, id, disabled, onChange }: TaskRelationshipSelectorProps) {
  const t = useTranslations();

  return (
    <EntitySelector<ProjectInterface>
      id={id}
      form={form}
      module={Modules.Project}
      retriever={(params) => ProjectService.findMany(params)}
      label={t("entities.projects", { count: 1 })}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

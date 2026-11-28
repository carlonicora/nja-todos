import { Module } from "@nestjs/common";
import { ProjectMemberGuard } from "./guards/project-member.guard";

@Module({ providers: [ProjectMemberGuard], exports: [ProjectMemberGuard] })
export class ProjectModule {}

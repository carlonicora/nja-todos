import { CanActivate, Injectable } from "@nestjs/common";

@Injectable()
export class ProjectMemberGuard implements CanActivate {
  canActivate(): boolean {
    return true;
  }
}

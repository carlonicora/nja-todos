import { Injectable } from "@nestjs/common";

@Injectable()
export class ActivityService {
  async record(params: { entityId: string; actorId: string; action: string }): Promise<void> {
    void params;
  }
}

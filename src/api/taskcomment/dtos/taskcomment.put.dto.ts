import { Type } from "class-transformer";
import { Equals, IsDefined, IsNotEmpty, IsString, IsUUID, ValidateNested } from "class-validator";
import { taskCommentMeta } from "../entities/taskcomment.meta";
import { TaskRefDataDTO } from "./taskcomment.post.dto";

export class TaskCommentPutAttributesDTO {
  @IsDefined()
  @IsString()
  @IsNotEmpty()
  content: string;
}

/**
 * Same as POST (02-dtos.md: PUT is a full replacement). The link is immutable:
 * TaskCommentService answers 400 for a task other than the comment's own.
 */
export class TaskCommentPutRelationshipsDTO {
  @IsDefined()
  @ValidateNested()
  @Type(() => TaskRefDataDTO)
  task: TaskRefDataDTO;
}

export class TaskCommentPutDataDTO {
  @Equals(taskCommentMeta.endpoint)
  type: string;

  @IsUUID()
  id: string;

  @ValidateNested()
  @IsNotEmpty()
  @Type(() => TaskCommentPutAttributesDTO)
  attributes: TaskCommentPutAttributesDTO;

  @ValidateNested()
  @IsDefined()
  @Type(() => TaskCommentPutRelationshipsDTO)
  relationships: TaskCommentPutRelationshipsDTO;
}

export class TaskCommentPutDTO {
  @ValidateNested()
  @IsNotEmpty()
  @Type(() => TaskCommentPutDataDTO)
  data: TaskCommentPutDataDTO;
}

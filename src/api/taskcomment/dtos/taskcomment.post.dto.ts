import { Type } from "class-transformer";
import { Equals, IsDefined, IsNotEmpty, IsString, IsUUID, ValidateNested } from "class-validator";
import { taskMeta } from "../../task/entities/task.meta";
import { taskCommentMeta } from "../entities/taskcomment.meta";

export class TaskCommentPostAttributesDTO {
  @IsDefined()
  @IsString()
  @IsNotEmpty()
  content: string;
}

export class TaskRefDTO {
  @Equals(taskMeta.endpoint)
  type: string;

  @IsUUID()
  id: string;
}

export class TaskRefDataDTO {
  @ValidateNested()
  @IsNotEmpty()
  @Type(() => TaskRefDTO)
  data: TaskRefDTO;
}

export class TaskCommentPostRelationshipsDTO {
  @IsDefined()
  @ValidateNested()
  @Type(() => TaskRefDataDTO)
  task: TaskRefDataDTO;
}

export class TaskCommentPostDataDTO {
  @Equals(taskCommentMeta.endpoint)
  type: string;

  @IsUUID()
  id: string;

  @ValidateNested()
  @IsNotEmpty()
  @Type(() => TaskCommentPostAttributesDTO)
  attributes: TaskCommentPostAttributesDTO;

  @ValidateNested()
  @IsDefined()
  @Type(() => TaskCommentPostRelationshipsDTO)
  relationships: TaskCommentPostRelationshipsDTO;
}

export class TaskCommentPostDTO {
  @ValidateNested()
  @IsNotEmpty()
  @Type(() => TaskCommentPostDataDTO)
  data: TaskCommentPostDataDTO;
}

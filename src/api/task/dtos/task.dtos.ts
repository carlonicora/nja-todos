import { UserDataDTO } from "@carlonicora/nestjs-neo4jsonapi";
import type { Type } from "@nestjs/common";
import { Type as TransformType } from "class-transformer";
import {
  ArrayNotEmpty,
  Equals,
  IsArray,
  IsBoolean,
  IsDateString,
  IsDefined,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  ValidateBy,
  ValidateNested,
} from "class-validator";
import { linkRelationships, type TodosModuleConfig, type TodosRelationshipConfig } from "../../config/todos.config";
import { TaskPriority } from "../../../shared/task.priority";
import { taskMeta } from "../entities/task.meta";

export interface TaskDtoClasses {
  TaskPostDTO: Type<unknown>;
  TaskPutDTO: Type<unknown>;
  TaskPatchDTO: Type<unknown>;
  TaskRelationshipsPatchDTO: Type<unknown>;
}

type Decorator = (target: object, propertyKey: string) => void;

/** Applies property decorators in code: the property names come from the app's configuration. */
function decorate(cls: Type<unknown>, property: string, decorators: Decorator[]): void {
  for (const decorator of decorators) decorator(cls.prototype, property);
}

function named<C extends Type<unknown>>(cls: C, name: string): C {
  Object.defineProperty(cls, "name", { value: name });
  return cls;
}

/** Reference DTO of one linked entity (`{ type, id }`), as references/backend/02-dtos.md § "Reference DTO". */
function buildRefDto(endpoint: string): Type<unknown> {
  class RefDTO {
    @Equals(endpoint)
    type: string;

    @IsUUID()
    id: string;
  }
  return RefDTO;
}

function buildOneDto(Ref: Type<unknown>): Type<unknown> {
  class OneDataDTO {
    @ValidateNested()
    @IsNotEmpty()
    @TransformType(() => Ref)
    data: unknown;
  }
  return OneDataDTO;
}

function buildManyDto(Ref: Type<unknown>, nonEmpty: boolean): Type<unknown> {
  class ManyDataDTO {
    @IsArray()
    @ValidateNested({ each: true })
    @TransformType(() => Ref)
    data: unknown[];
  }
  if (nonEmpty) decorate(ManyDataDTO, "data", [ArrayNotEmpty()]);
  return ManyDataDTO;
}

function buildLinkWrapper(entry: TodosRelationshipConfig): Type<unknown> {
  const Ref = buildRefDto(entry.model.endpoint);
  return entry.cardinality === "many" ? buildManyDto(Ref, !!entry.required) : buildOneDto(Ref);
}

class TaskPostAttributesDTO {
  @IsDefined()
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsBoolean()
  completed?: boolean;
}

class TaskPutAttributesDTO {
  @IsDefined()
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsBoolean()
  completed?: boolean;
}

class TaskPatchAttributesDTO {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  content?: string;

  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsBoolean()
  completed?: boolean;
}

/** PATCH attributes that may be left out but never cleared: `@IsOptional()` lets null through. */
const PATCH_NOT_NULL = ["name", "completed"] as const;

/**
 * Refuses `null` for the PATCH attributes that cannot be cleared (an emptied name is never
 * saved). Sits on the data's `attributes` property, because `@IsOptional()` skips every validator
 * of a null property.
 */
function NoNullPatchAttributes(): Decorator {
  return ValidateBy({
    name: "noNullPatchAttributes",
    validator: {
      validate: (value: unknown) =>
        !value ||
        typeof value !== "object" ||
        PATCH_NOT_NULL.every((field) => (value as Record<string, unknown>)[field] !== null),
      defaultMessage: () => `${PATCH_NOT_NULL.join(" and ")} cannot be null`,
    },
  });
}

/**
 * Builds the four task DTO classes from the app's relationship configuration. Called inside
 * TodosModule.forRoot ("Decisions on record → Dynamic classes"); the configured relationship
 * properties are decorated in code, everything else is a plain decorated class.
 */
export function buildTaskDtos(config: TodosModuleConfig): TaskDtoClasses {
  const writable = linkRelationships(config).filter((entry) => !entry.readOnly);
  const wrappers = new Map(writable.map((entry) => [entry.key, buildLinkWrapper(entry)]));
  const propertyOf = (entry: TodosRelationshipConfig) => entry.dtoKey ?? entry.key;

  const addLink = (cls: Type<unknown>, entry: TodosRelationshipConfig, mode: "full" | "patch") => {
    const Wrapper = wrappers.get(entry.key)!;
    decorate(cls, propertyOf(entry), [
      // PATCH: every relationship optional (02-dtos.md Decision Matrix). TaskService refuses a
      // body that leaves out a required changeable link; an absent immutable one keeps its value.
      mode === "full" && entry.required ? IsDefined() : IsOptional(),
      ValidateNested(),
      TransformType(() => Wrapper),
    ]);
  };
  const addAssignee = (cls: Type<unknown>) =>
    decorate(cls, "assignee", [IsOptional(), ValidateNested(), TransformType(() => UserDataDTO)]);

  // Relationships
  const TaskPostRelationshipsDTO = named(class {}, "TaskPostRelationshipsDTO");
  addAssignee(TaskPostRelationshipsDTO);
  for (const entry of writable) addLink(TaskPostRelationshipsDTO, entry, "full");

  const TaskPutRelationshipsDTO = named(class {}, "TaskPutRelationshipsDTO");
  addAssignee(TaskPutRelationshipsDTO);
  // PUT: same as POST (02-dtos.md Decision Matrix). An immutable link is validated here and
  // TaskService.putFromDTO refuses a value that differs from the stored one.
  for (const entry of writable) addLink(TaskPutRelationshipsDTO, entry, "full");

  const TaskRelationshipsPatchRelationshipsDTO = named(class {}, "TaskRelationshipsPatchRelationshipsDTO");
  for (const entry of writable) addLink(TaskRelationshipsPatchRelationshipsDTO, entry, "patch");

  // Data
  const buildData = (
    name: string,
    attributes: Type<unknown> | undefined,
    relationships: Type<unknown> | undefined,
    relationshipsRequired: boolean,
    attributeChecks: Decorator[] = [],
  ): Type<unknown> => {
    class DataDTO {
      @Equals(taskMeta.endpoint)
      type: string;

      @IsUUID()
      id: string;
    }
    if (attributes)
      decorate(DataDTO, "attributes", [
        ValidateNested(),
        IsNotEmpty(),
        ...attributeChecks,
        TransformType(() => attributes),
      ]);
    if (relationships)
      decorate(DataDTO, "relationships", [
        ValidateNested(),
        relationshipsRequired ? IsDefined() : IsOptional(),
        TransformType(() => relationships),
      ]);
    return named(DataDTO, name);
  };

  const TaskPostDataDTO = buildData(
    "TaskPostDataDTO",
    TaskPostAttributesDTO,
    TaskPostRelationshipsDTO,
    writable.some((e) => e.required),
  );
  const TaskPutDataDTO = buildData(
    "TaskPutDataDTO",
    TaskPutAttributesDTO,
    TaskPutRelationshipsDTO,
    writable.some((e) => e.required),
  );
  const TaskPatchDataDTO = buildData("TaskPatchDataDTO", TaskPatchAttributesDTO, undefined, false, [
    NoNullPatchAttributes(),
  ]);
  const TaskRelationshipsPatchDataDTO = buildData(
    "TaskRelationshipsPatchDataDTO",
    undefined,
    TaskRelationshipsPatchRelationshipsDTO,
    true,
  );

  // Top-level wrappers
  const buildWrapper = (name: string, Data: Type<unknown>): Type<unknown> => {
    class WrapperDTO {
      @ValidateNested()
      @IsNotEmpty()
      @TransformType(() => Data)
      data: unknown;
    }
    return named(WrapperDTO, name);
  };

  return {
    TaskPostDTO: buildWrapper("TaskPostDTO", TaskPostDataDTO),
    TaskPutDTO: buildWrapper("TaskPutDTO", TaskPutDataDTO),
    TaskPatchDTO: buildWrapper("TaskPatchDTO", TaskPatchDataDTO),
    TaskRelationshipsPatchDTO: buildWrapper("TaskRelationshipsPatchDTO", TaskRelationshipsPatchDataDTO),
  };
}

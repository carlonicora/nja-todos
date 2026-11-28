import { mergeMessages } from "@carlonicora/nextjs-jsonapi/core";
import libraryEn from "@carlonicora/nextjs-jsonapi/messages/en.json";
import libraryIt from "@carlonicora/nextjs-jsonapi/messages/it.json";
import todosEn from "@carlonicora/nja-todos/messages/en.json";
import todosIt from "@carlonicora/nja-todos/messages/it.json";
import en from "../../messages/en.json";
import it from "../../messages/it.json";

// Library first, then nja-todos, then the app: the app overrides any package text.
export const MESSAGES = {
  en: mergeMessages(mergeMessages(libraryEn, todosEn), en),
  it: mergeMessages(mergeMessages(libraryIt, todosIt), it),
};

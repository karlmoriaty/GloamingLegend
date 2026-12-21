// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { inject, type InjectionKey } from "vue";
import type { WorkbenchStore } from "./workbench";

export const WORKBENCH_STORE: InjectionKey<WorkbenchStore> = Symbol("gloaming-workbench-store");

export function useWorkbench(): WorkbenchStore {
  const store = inject(WORKBENCH_STORE);
  if (!store) throw new Error("Workbench store is not provided.");
  return store;
}

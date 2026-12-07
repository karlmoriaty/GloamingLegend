import { configureStore } from "@reduxjs/toolkit";
import { sceneApi } from "./sceneApi";

export const store = configureStore({
  reducer: {
    [sceneApi.reducerPath]: sceneApi.reducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(sceneApi.middleware),
});

export type AppDispatch = typeof store.dispatch;
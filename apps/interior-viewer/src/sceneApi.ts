import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";

export interface SceneManifest {
  name: string;
  title: string;
  version: string;
  sceneUrl: string;
}

export const sceneApi = createApi({
  reducerPath: "sceneApi",
  baseQuery: fetchBaseQuery({ baseUrl: "./" }),
  endpoints: (builder) => ({
    getInterior: builder.query<SceneManifest, void>({
      query: () => "scenes/interior/manifest.json",
    }),
  }),
});

export const { useGetInteriorQuery } = sceneApi;
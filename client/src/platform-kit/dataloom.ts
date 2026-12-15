export interface UploadFileResult {
  data: {
    file_path: string;
    bucket_id: string;
  } | null;
  error: Error | null;
}

export async function getDataloom() {
  return {
    storage: {
      from: (_bucketId: string) => ({
        uploadFile: async (
          _file: File,
          _options?: { filePath?: string; contentType?: string; upsert?: boolean },
        ): Promise<UploadFileResult> => ({
          data: null,
          error: new Error('Standalone demo storage falls back to inline payload upload'),
        }),
      }),
    },
  };
}

import { defineBuildConfig } from 'obuild/config'

export default defineBuildConfig({
  entries: [
    {
      type: 'bundle',
      // Keep the dynamic credential imports separate from the shared HTTP and OAuth code.
      // Only index is public. Flattening the root re-exports would inline both fallbacks.
      input: [
        './src/index.ts',
        './src/default-azure-credential.ts',
        './src/client-secret-credential.ts',
        './src/internal/client-certificate.ts',
        './src/app-configuration.ts',
      ],
    },
  ],
})

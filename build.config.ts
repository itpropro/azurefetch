import { defineBuildConfig } from 'obuild/config'

export default defineBuildConfig({
  entries: [
    {
      type: 'bundle',
      // Keep the dynamic credential imports separate from the shared HTTP and OAuth code.
      // Keep the SPA entry independent so neither platform imports the other credential chain.
      input: [
        './src/index.ts',
        './src/browser.ts',
        './src/default-azure-credential.ts',
        './src/client-secret-credential.ts',
        './src/internal/client-certificate.ts',
        './src/app-configuration.ts',
      ],
    },
  ],
})

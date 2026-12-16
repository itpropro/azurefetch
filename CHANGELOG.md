# Changelog

## [0.8.1](https://github.com/itpropro/azurefetch/compare/v0.8.0...v0.8.1) (2026-12-16)


### Bug Fixes

* **azurefetch:** align MSAL credential options and release invalid batch responses ([320921e](https://github.com/itpropro/azurefetch/commit/320921ea8c100c176bf941928e26ff707326bde3))
* **azurefetch:** align MSAL credential options and release invalid batch responses ([#87](https://github.com/itpropro/azurefetch/issues/87)) ([de30e71](https://github.com/itpropro/azurefetch/commit/de30e71e12cb46228e4621ea2bcb004a75ed8fbd))
* **azurefetch:** reuse matching client tokens for narrower scope requests ([9d3f3d3](https://github.com/itpropro/azurefetch/commit/9d3f3d38411df58731948489ca95ff35f6d6034e))

## [0.8.0](https://github.com/itpropro/azurefetch/compare/v0.7.0...v0.8.0) (2026-12-15)


### Features

* **azurefetch:** add browser PKCE sign-in and claims challenge retries ([a9a1991](https://github.com/itpropro/azurefetch/commit/a9a1991e8b0168043806965b4345ba79b2e65067))
* **azurefetch:** add browser PKCE sign-in and claims challenge retries ([#85](https://github.com/itpropro/azurefetch/issues/85)) ([3003761](https://github.com/itpropro/azurefetch/commit/30037611dc4ef6df8c5fc4f5ddf808ec9e06e99f))
* **azurefetch:** `AzureClientCredential` now accepts MSAL applications. If you handle credentials directly, check `'getToken' in credential` before calling `getToken()`.
* **azurefetch:** add MSAL client credentials and slim service imports ([#84](https://github.com/itpropro/azurefetch/issues/84)) ([c701e15](https://github.com/itpropro/azurefetch/commit/c701e15ab778f8b245fa825fb031b912b2452a84))
* **core:** support MSAL client credentials and slim service imports ([40d8756](https://github.com/itpropro/azurefetch/commit/40d8756ce9dff2fd353a6f3178771c13ddde92b6))


### Bug Fixes

* **azurefetch:** harden blob URLs, Key Vault parsing and release checkout ([4ffb66c](https://github.com/itpropro/azurefetch/commit/4ffb66c46c8ac37bf30e02d61e79ddb19cc02efe))
* **azurefetch:** harden storage URLs, Key Vault, PowerShell and release ([#81](https://github.com/itpropro/azurefetch/issues/81)) ([8f8f156](https://github.com/itpropro/azurefetch/commit/8f8f1569c49045fa4caa543fac0fc97e227cded5))
* **azurefetch:** keep SPA startup available during session recovery ([0930e28](https://github.com/itpropro/azurefetch/commit/0930e287384d9f75d111c434ddcd5043913b279a))
* **azurefetch:** restore tab sessions and preserve MSAL account claims ([5dded0c](https://github.com/itpropro/azurefetch/commit/5dded0c1c4defbea24155c3f87df69d9cf46e363))
* **azurefetch:** stop Azure PowerShell lookup in the working directory ([ea56a70](https://github.com/itpropro/azurefetch/commit/ea56a70e412d0652c822cb597a847020bf82cb03))
* **core:** align MSAL cancellation, claims and tenant handling ([c6b9a5e](https://github.com/itpropro/azurefetch/commit/c6b9a5e6f2a909f4f55c405e32d78c33f444d6e6))
* **core:** match MSAL tenant metadata for app-only tokens ([207dcb3](https://github.com/itpropro/azurefetch/commit/207dcb3f9367e37039af1e5c869d7be1e963e2f9))

## [0.7.0](https://github.com/itpropro/azurefetch/compare/v0.6.2...v0.7.0) (2026-11-18)


### ⚠ BREAKING CHANGES

* **azurefetch:** honor tenant and claims credential requests ([#76](https://github.com/itpropro/azurefetch/issues/76))
* **azurefetch:** restrict credential transport defaults ([#69](https://github.com/itpropro/azurefetch/issues/69))
* **azurefetch:** serialize OData filter literals ([#68](https://github.com/itpropro/azurefetch/issues/68))

### Bug Fixes

* **appconfig:** validate sync tokens before storing them ([d284ed7](https://github.com/itpropro/azurefetch/commit/d284ed7cd759b6dc7bd03b7a8fcf4f72db4611fd))
* **azurefetch:** clear temporary key bytes after import ([768f52e](https://github.com/itpropro/azurefetch/commit/768f52e57ebd92049fb5b4b926460d3cb8335e68))
* **azurefetch:** clear temporary key bytes after import ([#71](https://github.com/itpropro/azurefetch/issues/71)) ([bdd8d15](https://github.com/itpropro/azurefetch/commit/bdd8d15aaad632217cc80580cfdb903e13b52614))
* **azurefetch:** compare sync-token sequences exactly ([1a92b10](https://github.com/itpropro/azurefetch/commit/1a92b10272390d6f0cb33d85a54f610daf773a69))
* **azurefetch:** honor request cancellation during token acquisition ([#78](https://github.com/itpropro/azurefetch/pull/78))
* **azurefetch:** handle out-of-range blob XML character references ([00c772d](https://github.com/itpropro/azurefetch/commit/00c772d0038886d6674420b4aa64a6ef30771944))
* **azurefetch:** handle out-of-range blob XML character references ([#70](https://github.com/itpropro/azurefetch/issues/70)) ([885a3a4](https://github.com/itpropro/azurefetch/commit/885a3a42120e6f1b8b61cbfdd2b93fbe197a643f))
* **azurefetch:** honor tenant and CAE credential requests ([61b974d](https://github.com/itpropro/azurefetch/commit/61b974dea5dcda3a9e4bf51e2884c74e62cb3745))
* **azurefetch:** honor tenant and claims credential requests ([#76](https://github.com/itpropro/azurefetch/issues/76)) ([75c409e](https://github.com/itpropro/azurefetch/commit/75c409e8d2f5e16cbdba1e027ac3264249d0a951))
* **azurefetch:** keep table continuation options separate ([b3969f0](https://github.com/itpropro/azurefetch/commit/b3969f0714f2d637bfb625ae3c13a4e8d198734a))
* **azurefetch:** keep table continuation options separate ([#74](https://github.com/itpropro/azurefetch/issues/74)) ([9e42d7d](https://github.com/itpropro/azurefetch/commit/9e42d7d320bc86a49eeabb5b9a4183d78561b4d3))
* **azurefetch:** match URL trimming before table path validation ([e4a9d4b](https://github.com/itpropro/azurefetch/commit/e4a9d4b73b341efa1a109b756dc12973e25f569f))
* **azurefetch:** omit URL queries from blob batch diagnostics ([#66](https://github.com/itpropro/azurefetch/issues/66)) ([f496bab](https://github.com/itpropro/azurefetch/commit/f496bab98d87e0a7ecafb7085e772e1a753e99e5))
* **azurefetch:** parse blob batch response headers in their MIME blocks ([14f182e](https://github.com/itpropro/azurefetch/commit/14f182e7e0f3a4085a6fefad1393d6fc4c917dcd))
* **azurefetch:** parse complete batch response identifiers ([6ee32e8](https://github.com/itpropro/azurefetch/commit/6ee32e8f5d8d69d74d3c2fffe4d571c38bc3722d))
* **azurefetch:** preserve an explicit OData Int64 suffix ([3d07e26](https://github.com/itpropro/azurefetch/commit/3d07e26fa9ddc5f672ddd482f075e45a8e6f1a48))
* **azurefetch:** preserve compatible managed identity and developer token fallback ([646cb0f](https://github.com/itpropro/azurefetch/commit/646cb0f95df2709c84105556311fbe968012809e))
* **azurefetch:** preserve direct fetch redirect and referrer settings ([26c27b8](https://github.com/itpropro/azurefetch/commit/26c27b80280037ecf82f5011868af7a0d3751b74))
* **azurefetch:** preserve navigation state for direct Fetch requests ([802b243](https://github.com/itpropro/azurefetch/commit/802b243cec8cad61beeaac3b8c9e2006946dd6bd))
* **azurefetch:** reject blank workload identity assertions ([0f0261b](https://github.com/itpropro/azurefetch/commit/0f0261bf5e84781c08e0d74b0687e9c444e374d2))
* **azurefetch:** reject blank workload identity assertions ([#75](https://github.com/itpropro/azurefetch/issues/75)) ([3c5d146](https://github.com/itpropro/azurefetch/commit/3c5d1469b2953b87906d20bc2c97e1827e13d278))
* **azurefetch:** report invalid character references in blob listings ([1bb54f1](https://github.com/itpropro/azurefetch/commit/1bb54f130c4b80a2cf5ae9cc9cfc47d6cc681a96))
* **azurefetch:** restrict credential transport defaults ([75c89e3](https://github.com/itpropro/azurefetch/commit/75c89e3c29b2eff25983f98f26f0b179e8120e20))
* **azurefetch:** restrict credential transport defaults ([#69](https://github.com/itpropro/azurefetch/issues/69)) ([1120a6c](https://github.com/itpropro/azurefetch/commit/1120a6cc3f4df305932ce9998e528b7b847fe1c2))
* **azurefetch:** retain managed identity when no tenant is configured ([1ef143d](https://github.com/itpropro/azurefetch/commit/1ef143d5c07ba79796f2f389b49ea2e82258048c))
* **azurefetch:** serialize Int64 and Date literals consistently ([e797d76](https://github.com/itpropro/azurefetch/commit/e797d7698774df8f94496f63c016543538a9a234))
* **azurefetch:** serialize OData filter literals ([#68](https://github.com/itpropro/azurefetch/issues/68)) ([81e8d7f](https://github.com/itpropro/azurefetch/commit/81e8d7f9c5066d9d4ba9ff4282c9839d5014d864))
* **azurefetch:** stop parsing blob batch responses at the closing MIME delimiter ([d0689d0](https://github.com/itpropro/azurefetch/commit/d0689d0ac46789740066c476be94f2a76339b839))
* **azurefetch:** validate blob batch response IDs ([#67](https://github.com/itpropro/azurefetch/issues/67)) ([c78f6ee](https://github.com/itpropro/azurefetch/commit/c78f6ee520a5f499743305947dcef269af1c0946))
* **azurefetch:** validate developer credential inputs ([72e277f](https://github.com/itpropro/azurefetch/commit/72e277fa11e3d76029d149f1f636f6150c1a5821))
* **azurefetch:** validate developer credential inputs ([#77](https://github.com/itpropro/azurefetch/issues/77)) ([19638b7](https://github.com/itpropro/azurefetch/commit/19638b709bc3dfcc997ef2fd3d619de530b72e79))
* **azurefetch:** validate resource names and authority paths ([6001048](https://github.com/itpropro/azurefetch/commit/60010483eb9b722ac402bdaf2e970a26c5df49ea))
* **azurefetch:** validate resource names and authority paths ([#73](https://github.com/itpropro/azurefetch/issues/73)) ([c9725b4](https://github.com/itpropro/azurefetch/commit/c9725b4e7897504e1e34347020f5f0e13a9984d3))
* **azurefetch:** validate sync tokens before storing them ([#65](https://github.com/itpropro/azurefetch/issues/65)) ([e4d14fe](https://github.com/itpropro/azurefetch/commit/e4d14feaf6789cf3de907c706ec6b43c589257f6))
* **azurefetch:** validate table URL paths before normalization ([90f52a3](https://github.com/itpropro/azurefetch/commit/90f52a3772749ec09f0ed21c2c2e7a8647847aa0))
* **blob:** omit URL queries from batch diagnostics ([7d6cdd0](https://github.com/itpropro/azurefetch/commit/7d6cdd05e06d660b8a21053ae8a18a603f43409f))
* **blob:** validate batch response IDs ([651a7b3](https://github.com/itpropro/azurefetch/commit/651a7b3b55b757d96e603ca74bf37d50e4841757))
* **table:** serialize OData filter literals ([acbf175](https://github.com/itpropro/azurefetch/commit/acbf175446bac85d5a690549c303e8f13eb38e7d))

### Documentation

* **azurefetch:** clarify how App Configuration listing filters apply to full keys ([#72](https://github.com/itpropro/azurefetch/pull/72))

## [0.6.2](https://github.com/itpropro/azurefetch/compare/v0.6.1...v0.6.2) (2026-10-25)


### Bug Fixes

* **core:** trim and parse configuration input in linear time ([d6f7bf1](https://github.com/itpropro/azurefetch/commit/d6f7bf10028647eeb9601a1a6c1564e7b40488b8))
* **core:** trim and parse configuration input in linear time ([#62](https://github.com/itpropro/azurefetch/issues/62)) ([75b9d0e](https://github.com/itpropro/azurefetch/commit/75b9d0eb106f6714e2461537fed5289b2ac5a2d9))

## [0.6.1](https://github.com/itpropro/azurefetch/compare/v0.6.0...v0.6.1) (2026-10-25)


### Bug Fixes

* **release:** ship the MIT license in the npm package ([f37202b](https://github.com/itpropro/azurefetch/commit/f37202b8af3dccf981b26be4fc5f04556b2df68b))

## [0.6.0](https://github.com/itpropro/azurefetch/compare/v0.5.0...v0.6.0) (2026-10-24)


### ⚠ BREAKING CHANGES

* **core:** cover the data-tables entity operations in TableClient ([#55](https://github.com/itpropro/azurefetch/issues/55))
* **core:** entity property values extend beyond JSON primitives, and typed service properties decode into Date, bigint, Uint8Array and { value, type: 'Guid' }. Reads return TableEntityResult instead of TableEntity: it carries etag and timestamp, and a projection may omit its keys and timestamp. TableEntityResponse, TableGetEntityResponse and TableEntityPage use it. Table requests ask for odata=minimalmetadata, and entity reads reject responses without odata.etag.

### Features

* **core:** close the remaining Azure Identity gaps ([#54](https://github.com/itpropro/azurefetch/issues/54)) ([fea1041](https://github.com/itpropro/azurefetch/commit/fea1041b328681f79be266960e43f4ad6a3bdeb9))
* **core:** cover the data-tables entity operations in TableClient ([b75fc53](https://github.com/itpropro/azurefetch/commit/b75fc534ed72223fe2536675e517a480e2603130)), closes [#53](https://github.com/itpropro/azurefetch/issues/53)
* **core:** cover the data-tables entity operations in TableClient ([#55](https://github.com/itpropro/azurefetch/issues/55)) ([3968c21](https://github.com/itpropro/azurefetch/commit/3968c2127d99b081fd050956d604332eeaefa20d))
* **core:** honor getToken options in credentials ([ed7d1ad](https://github.com/itpropro/azurefetch/commit/ed7d1ada4a27c9c193b56199aedac228937677cc)), closes [#50](https://github.com/itpropro/azurefetch/issues/50)
* **core:** read certificate and password sources in the default chain ([7173627](https://github.com/itpropro/azurefetch/commit/7173627b695f1e834a444caf279c9100a977d9c6)), closes [#52](https://github.com/itpropro/azurefetch/issues/52)
* **core:** retry transient failures with backoff and wait hints ([769d651](https://github.com/itpropro/azurefetch/commit/769d651fe30a8641168bc8800f2a9c6e19d81522)), closes [#51](https://github.com/itpropro/azurefetch/issues/51)
* **core:** return entity etags from writes and merge upserts ([4f8ce72](https://github.com/itpropro/azurefetch/commit/4f8ce721aea2e7da9f77d3ccce8d47b505566004))
* **core:** return entity etags from writes and merge upserts ([#58](https://github.com/itpropro/azurefetch/issues/58)) ([b9015c2](https://github.com/itpropro/azurefetch/commit/b9015c28a1bfde5d40956f4ffb3151fe0e43008c))
* **core:** sign client certificate assertions with Web Crypto ([64319f2](https://github.com/itpropro/azurefetch/commit/64319f217e28b73fa03f48243c8080ad64a4e05d)), closes [#52](https://github.com/itpropro/azurefetch/issues/52)


### Bug Fixes

* **core:** keep a property named __proto__ in table entities ([891ad6a](https://github.com/itpropro/azurefetch/commit/891ad6ad3fa7c787b4ac4904ee238de955a626bf)), closes [#53](https://github.com/itpropro/azurefetch/issues/53)
* **core:** keep a valid cached token when its refresh fails ([b0e0982](https://github.com/itpropro/azurefetch/commit/b0e098202192b949edda80c3b689f5f2283c6f6a)), closes [#49](https://github.com/itpropro/azurefetch/issues/49)
* **core:** key default credential tokens by the effective tenant ([208e6d5](https://github.com/itpropro/azurefetch/commit/208e6d5b732841d03ac66cb8561ab9426759165d)), closes [#50](https://github.com/itpropro/azurefetch/issues/50)
* **core:** name the claims call's tenant in re-login commands ([bb2835d](https://github.com/itpropro/azurefetch/commit/bb2835d96624253b2c5a8cf58d969b05498da96f)), closes [#50](https://github.com/itpropro/azurefetch/issues/50)
* **core:** stop retries for cancellation and unbuildable requests ([9f31dd6](https://github.com/itpropro/azurefetch/commit/9f31dd6aac9539be80e3eb37ef55f6a07cfece33)), closes [#51](https://github.com/itpropro/azurefetch/issues/51)

## [0.5.0](https://github.com/itpropro/azurefetch/compare/v0.4.0...v0.5.0) (2026-10-24)


### Features

* **core:** add client secret and workload identity credentials ([537272f](https://github.com/itpropro/azurefetch/commit/537272fa415078c2c32e1dd65887c9df81911946))
* **core:** add client secret and workload identity credentials ([#44](https://github.com/itpropro/azurefetch/issues/44)) ([6ba3efc](https://github.com/itpropro/azurefetch/commit/6ba3efcd5ddfb24a83b236d2d9f911c1f23febf0))

## [0.4.0](https://github.com/itpropro/azurefetch/compare/v0.3.2...v0.4.0) (2026-10-24)


### ⚠ BREAKING CHANGES

* **core:** AppConfigurationPageSettings, KeyVaultPageSettings and ListPropertiesOptions were removed in the Key Vault and App Configuration commit; use PageSettings and KeyVaultRequestOptions. AzureRequestError no longer carries the parsed service error body as its cause.
* **core:** TableListEntitiesOptions was removed in the previous Table commit; use ListOptions. Failed transactions report the status of the failed sub-response without a service error code.
* **core:** KeyVaultRequestError and AppConfigurationRequestError are replaced by AzureRequestError. App Configuration drops the fields, acceptDateTime and tagsFilter options, the page etag and response, and the camelCase response fallbacks. Key Vault drops maxPageSize and the page response; SetSecretOptions/UpdateSecretPropertiesOptions become SecretAttributesOptions and the page types become SecretPage.
* **core:** BlobServiceClientOptions, ParsedConnectionString, BlobBatchDeleteBlobOptions and BlobItem.metadata were removed in the previous Blob commit; use StorageClientOptions and BlobDeleteOptions.
* **core:** TableClient is constructed with (tableUrl, credential, options), TableClient.list, TableServiceClient.request, the update mode parameters and nextPartitionKey/nextRowKey are removed, entity keys must use partitionKey/rowKey, entity properties are JSON primitives, transaction actions are one TableTransactionAction union, convenience results no longer include the Response, upsertEntity returns nothing, and the convenience request options are reduced to uploadText's contentType.
* **core:** AccountSASPermissions, getAccountNameFromUrl, BlockBlobClient.downloadToBuffer/exists, ContainerClient.deleteBlob/ getBlobBatchClient, BlobServiceClient.request and BlobBatch are removed. Batch deletes use BlobBatchClient.deleteBlobs(urls, options) and return { status, errorCode } per sub-request. BlockBlobClient.upload no longer takes a content length, list pages no longer carry nextMarker, client constructors take (url, credential, options), StorageSharedKeyCredential no longer exposes accountKey, and ES2023 array methods are required.
* **core:** shouldRefreshToken, getAuthorizationHeader, createTokenProvider and the TokenProvider/TokenReuseOptions types are no longer exported, AzureClient.sign is removed, getManagedIdentityToken no longer accepts probeTimeoutMs, and Deno 1 is no longer supported for developer credentials.

### Bug Fixes

* **core:** accept trailing-slash table URLs and surface other conflicts ([af97977](https://github.com/itpropro/azurefetch/commit/af979770e8c87c16853e2cec5275b9f70d327fe4)), closes [#38](https://github.com/itpropro/azurefetch/issues/38)
* **core:** fix credential sources and simplify their plumbing ([da681a0](https://github.com/itpropro/azurefetch/commit/da681a0189e169c2772fa5f18a732c54551fd5df)), closes [#38](https://github.com/itpropro/azurefetch/issues/38)
* **core:** keep batch deletes inside the client's account ([82e0f63](https://github.com/itpropro/azurefetch/commit/82e0f63cd0d7bb47ca316cb33ee6bfef1b9c7a0a)), closes [#38](https://github.com/itpropro/azurefetch/issues/38)
* **core:** keep blob names and secret listings in their own scope ([2d1002d](https://github.com/itpropro/azurefetch/commit/2d1002de91a4b649c98b6023a8d0e46cc4f0a585)), closes [#38](https://github.com/itpropro/azurefetch/issues/38)
* **core:** keep credential failures that occur after the response headers ([2ce8e5d](https://github.com/itpropro/azurefetch/commit/2ce8e5dab2b9b29b41665af623fbc4d6fdd34b4a)), closes [#38](https://github.com/itpropro/azurefetch/issues/38)
* **core:** move Table onto shared storage plumbing ([d7740f7](https://github.com/itpropro/azurefetch/commit/d7740f7019341edb6551b1f1c3734907f61fecc7)), closes [#38](https://github.com/itpropro/azurefetch/issues/38)
* **core:** sanitize malformed token responses and keep vault path prefixes ([f272f55](https://github.com/itpropro/azurefetch/commit/f272f55e0d447147b766838da191f54187c3cccb)), closes [#38](https://github.com/itpropro/azurefetch/issues/38)
* **core:** share errors and paging across Key Vault and App Config ([5bba823](https://github.com/itpropro/azurefetch/commit/5bba8232e32115e3d542f9f8f881910d5b279b1c)), closes [#38](https://github.com/itpropro/azurefetch/issues/38)
* **core:** share storage request plumbing and slim the Blob API ([f009be1](https://github.com/itpropro/azurefetch/commit/f009be14686b1c42d7bc78a1542ff01857835a94)), closes [#38](https://github.com/itpropro/azurefetch/issues/38)

## [0.3.2](https://github.com/itpropro/azurefetch/compare/v0.3.1...v0.3.2) (2026-08-25)


### Bug Fixes

* **release:** harden npm publication boundary ([#36](https://github.com/itpropro/azurefetch/issues/36)) ([4d83f4c](https://github.com/itpropro/azurefetch/commit/4d83f4c34e2cc6a23904dec1d53765b48f82b909))

## [0.3.1](https://github.com/itpropro/azurefetch/compare/v0.3.0...v0.3.1) (2026-08-25)


### Bug Fixes

* **release:** declare npm provenance repository ([#29](https://github.com/itpropro/azurefetch/issues/29)) ([a503299](https://github.com/itpropro/azurefetch/commit/a503299c27a730867097603ee395040fa29e49b0))
* **release:** ignore generated changelog formatting ([#26](https://github.com/itpropro/azurefetch/issues/26)) ([a8ae05e](https://github.com/itpropro/azurefetch/commit/a8ae05e33a16a83f5ec747d1d10044b50a303b99))
* **release:** parse npm 12 pack output ([#28](https://github.com/itpropro/azurefetch/issues/28)) ([fc1d2af](https://github.com/itpropro/azurefetch/commit/fc1d2affc3041238fb22a1ad7eb48dc994a19914))

## [0.3.0](https://github.com/itpropro/azurefetch/compare/v0.2.0...v0.3.0) (2026-08-25)


### Features

* **core:** add bounded developer authentication ([#22](https://github.com/itpropro/azurefetch/issues/22)) ([46a3473](https://github.com/itpropro/azurefetch/commit/46a34737a3502d9bfe11f42f80cce9c540506e59)), closes [#19](https://github.com/itpropro/azurefetch/issues/19)

## [0.2.0](https://github.com/itpropro/azurefetch/compare/v0.1.0...v0.2.0) (2026-08-25)

### Features

- **core:** Updated package name to azurefetch ([6ea7d03](https://github.com/itpropro/azurefetch/commit/6ea7d038e868d3b59f8c844dc57d4c711cee8353))

### Bug Fixes

- **core:** canonicalize zero-byte storage requests ([ec18031](https://github.com/itpropro/azurefetch/commit/ec180313ea0a53c3a97e15bf88a99bb1304477cf))
- **core:** implement atomic table transactions ([98fe18b](https://github.com/itpropro/azurefetch/commit/98fe18b552eb461304eb36c0496fd965b568fbf1))
- **core:** merge authentication hardening ([5649d70](https://github.com/itpropro/azurefetch/commit/5649d70f8fad962458a6ec684a36bfa0f95e712e))
- **core:** merge storage protocol corrections ([23c9d9c](https://github.com/itpropro/azurefetch/commit/23c9d9ca34f04bc8d7960689af122214240bfa0e))
- **core:** require HTTPS credential endpoints ([b32f2e0](https://github.com/itpropro/azurefetch/commit/b32f2e005425c383d6d9ffdafc3686dddfba8353))
- **core:** restrict Key Vault continuation origins ([0f729f8](https://github.com/itpropro/azurefetch/commit/0f729f8aae9d67803fcaca4f6c525a70a373223e))
- **core:** retain App Configuration sync tokens ([7dca503](https://github.com/itpropro/azurefetch/commit/7dca503f7929f48b9b5fe46cfa9a45c2fd066afb))
- **core:** sign account SAS URLs ([e816bab](https://github.com/itpropro/azurefetch/commit/e816babfd61e8b07d3cf53bb039cc5e6476c1bc0))
- **core:** support standard Azure access tokens ([f216023](https://github.com/itpropro/azurefetch/commit/f2160237803eba9a59df529fde063a159be14e78))
- **deps:** merge consistency and dependency safety ([91c94bb](https://github.com/itpropro/azurefetch/commit/91c94bbde4081af292845240ae4245ca7766617c))
- **deps:** resolve development advisories ([5ba1fee](https://github.com/itpropro/azurefetch/commit/5ba1fee5f836019f9b2b2c9f35c6d82afce0b2aa))
- harden Azure request and storage semantics ([e7a3c97](https://github.com/itpropro/azurefetch/commit/e7a3c97f04f5cf684234d4f92df384e1924a999b))
- **managed-identity:** support valid IMDS token requests ([5169f77](https://github.com/itpropro/azurefetch/commit/5169f776cc1828df87e3f66bda8d9164321ce6db))

## v0.1.0

[compare changes](https://github.com/itpropro/azurefetch/compare/v0.0.2...v0.1.0)

### 🚀 Enhancements

- **core:** ⚠️ Move default credentials to root export ([5ff0f1a](https://github.com/itpropro/azurefetch/commit/5ff0f1a))

#### ⚠️ Breaking Changes

- **core:** ⚠️ Move default credentials to root export ([5ff0f1a](https://github.com/itpropro/azurefetch/commit/5ff0f1a))

### ❤️ Contributors

- Jan-Henrik Damaschke ([@itpropro](https://github.com/itpropro))

## v0.0.2

### 🚀 Enhancements

- **managed-identity:** Add default credential chain ([e7a6982](https://github.com/itpropro/azurefetch/commit/e7a6982))
- **core:** Expand blob compatibility coverage ([7872865](https://github.com/itpropro/azurefetch/commit/7872865))
- **core:** Cache tokens and add table coverage ([545a0c2](https://github.com/itpropro/azurefetch/commit/545a0c2))
- **core:** Add standalone storage benchmark ([da77fa7](https://github.com/itpropro/azurefetch/commit/da77fa7))
- **core:** Introduce shared request client layer ([6dbae50](https://github.com/itpropro/azurefetch/commit/6dbae50))
- **core:** Split edge-safe runtime entrypoints ([766c590](https://github.com/itpropro/azurefetch/commit/766c590))
- **core:** Add key vault secrets client ([db42ef1](https://github.com/itpropro/azurefetch/commit/db42ef1))
- **core:** Add app configuration and simplify public exports ([4bb5feb](https://github.com/itpropro/azurefetch/commit/4bb5feb))

### 🏡 Chore

- **config:** Initial setup ([d1bfda8](https://github.com/itpropro/azurefetch/commit/d1bfda8))
- **core:** Expand gitignore patterns ([40db9cc](https://github.com/itpropro/azurefetch/commit/40db9cc))
- **core:** Refine gitignore coverage ([6e24c54](https://github.com/itpropro/azurefetch/commit/6e24c54))

### ✅ Tests

- **core:** Add blob edge-case compatibility tests ([522285e](https://github.com/itpropro/azurefetch/commit/522285e))

### ❤️ Contributors

- Jan-Henrik Damaschke ([@itpropro](https://github.com/itpropro))

## Unreleased

### Added

- Added `getDefaultAzureCredentialToken` as a minimal default Azure credential chain with ordered fallback:
  managed identity, environment service principal, Azure CLI, and Azure PowerShell.
- Added cross-environment command execution helper used by CLI and PowerShell token acquisition.
- Added coverage for default credential orchestration and command fallbacks in tests.

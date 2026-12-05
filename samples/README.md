# Sample data

Everything here is **synthetic**, written for the Forge demo. No client data, real companies or real quotes are used.

`switchgear-480v/project.json` is the single source: a data center project, a 480 V switchgear package and three vendor bids. The PDFs are generated from it:

```bash
node scripts/dev/make-samples.mjs
```

The bids differ on purpose so there is something to find:

| Vendor | What is planted |
|---|---|
| Northline | Complete scope, compliant ratings, certificate on file, 22 week lead time |
| Brightwater | Lowest base price, excludes freight, testing and commissioning, 38 week lead time, states 480 V but not phase or frequency |
| Cordova | 50 kA short circuit rating against a 65 kA requirement, no payment terms, tight 26 week lead time |

`seed-demo.mjs` loads this data into a running Forge: `node scripts/dev/seed-demo.mjs`.

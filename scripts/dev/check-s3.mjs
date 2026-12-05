// Checks the S3 bucket is reachable and prints its region and CORS rules. Prints no secrets.
// Usage: node scripts/dev/check-s3.mjs [--set-cors]   (--set-cors changes the bucket; ask first)
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(new URL("../../apps/api/package.json", import.meta.url));
require("dotenv").config({ path: fileURLToPath(new URL("../../.env", import.meta.url)), quiet: true });
const { S3Client, HeadBucketCommand, GetBucketCorsCommand, PutBucketCorsCommand } = require("@aws-sdk/client-s3");

const Bucket = process.env.AWS_S3_BUCKET;
const region = process.env.AWS_REGION;
const missing = ["AWS_S3_BUCKET", "AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"].filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Missing in .env: ${missing.join(", ")}`);
  process.exit(1);
}
const client = new S3Client({ region });
try {
  const head = await client.send(new HeadBucketCommand({ Bucket }));
  console.log(`Bucket reachable. Region: ${head.BucketRegion ?? region}`);
} catch (err) {
  const actual = err.$response?.headers?.["x-amz-bucket-region"];
  console.error(`HeadBucket failed (${err.$metadata?.httpStatusCode} ${err.name}).${actual ? ` Bucket region is ${actual}, .env says ${region}.` : ""}`);
  process.exit(1);
}

const rules = [{ AllowedOrigins: ["http://localhost:3000"], AllowedMethods: ["PUT", "GET"], AllowedHeaders: ["content-type"], MaxAgeSeconds: 3000 }];
if (process.argv.includes("--set-cors")) {
  await client.send(new PutBucketCorsCommand({ Bucket, CORSConfiguration: { CORSRules: rules } }));
  console.log("CORS rule written.");
}
try {
  console.log("CORS:", JSON.stringify((await client.send(new GetBucketCorsCommand({ Bucket }))).CORSRules));
} catch (err) {
  console.log(`CORS: could not read (${err.name}). Browser uploads need this rule on the bucket:`);
  console.log(JSON.stringify(rules, null, 2));
}

const fs = require("node:fs");
const path = require("node:path");
const {
  withDangerousMod,
  withGradleProperties,
  withStringsXml,
  withAppBuildGradle,
} = require("@expo/config-plugins");

const GRADLE_PROPERTY = "android.useFullClasspathForDexingTransform";
const BLOB_AUTHORITY = "com.clerkme.app.blobprovider";
const PROGUARD_RULES = [
  "-keep class realtimekit.org.webrtc.** { *; }",
  "-dontwarn org.chromium.build.BuildHooksAndroid",
  "",
].join("\\n");

function withRealtimeKitAndroidRelease(config) {
  config = withGradleProperties(config, (mod) => {
    const existing = mod.modResults.find(
      (entry) => entry.type === "property" && entry.key === GRADLE_PROPERTY,
    );
    if (existing) {
      existing.value = "true";
    } else {
      mod.modResults.push({
        type: "property",
        key: GRADLE_PROPERTY,
        value: "true",
      });
    }
    return mod;
  });

  config = withStringsXml(config, (mod) => {
    const resources = mod.modResults.resources || (mod.modResults.resources = {});
    const current = resources.string;
    const strings = current
      ? Array.isArray(current) ? current : [current]
      : [];
    const existing = strings.find((entry) => entry?.$?.name === "blob_provider_authority");
    if (existing) {
      existing._ = BLOB_AUTHORITY;
    } else {
      strings.push({
        $: { name: "blob_provider_authority" },
        _: BLOB_AUTHORITY,
      });
    }
    resources.string = strings;
    return mod;
  });

  config = withAppBuildGradle(config, (mod) => {
    let contents = mod.modResults.contents;
    const releaseStart = contents.indexOf("release {");
    if (releaseStart === -1) {
      throw new Error("ClerkMe could not find the Android release build type for RealtimeKit ProGuard configuration.");
    }

    const releaseOpen = contents.indexOf("{", releaseStart);
    let depth = 0;
    let releaseClose = -1;
    for (let index = releaseOpen; index < contents.length; index += 1) {
      if (contents[index] === "{") depth += 1;
      if (contents[index] === "}") {
        depth -= 1;
        if (depth === 0) {
          releaseClose = index;
          break;
        }
      }
    }
    if (releaseClose === -1) {
      throw new Error("ClerkMe could not parse the Android release build type.");
    }

    const releaseBlock = contents.slice(releaseOpen, releaseClose + 1);
    if (!/proguardFiles[^\\n]*proguard-rules\\.pro/.test(releaseBlock)) {
      contents =
        contents.slice(0, releaseOpen + 1) +
        "\\n            proguardFiles getDefaultProguardFile('proguard-android.txt'), 'proguard-rules.pro'" +
        contents.slice(releaseOpen + 1);
    }
    mod.modResults.contents = contents;
    return mod;
  });

  config = withDangerousMod(config, [
    "android",
    async (mod) => {
      const rulesPath = path.join(
        mod.modRequest.platformProjectRoot,
        "app",
        "proguard-rules.pro",
      );
      fs.mkdirSync(path.dirname(rulesPath), { recursive: true });
      const existing = fs.existsSync(rulesPath) ? fs.readFileSync(rulesPath, "utf8") : "";
      const missingRules = PROGUARD_RULES
        .trimEnd()
        .split("\\n")
        .filter((line) => !existing.split(/\\r?\\n/).includes(line));
      if (missingRules.length) {
        fs.appendFileSync(
          rulesPath,
          (existing && !existing.endsWith("\\n") ? "\\n" : "") +
            missingRules.join("\\n") +
            "\\n",
        );
      }
      return mod;
    },
  ]);

  return config;
}

module.exports = withRealtimeKitAndroidRelease;

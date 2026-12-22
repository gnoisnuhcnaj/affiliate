# Mobile MCP read-only adapter

Date: 2026-11-14. Internal connector core, not exercised against a real phone. Update: pinned runtime packages have now been downloaded into the isolated Windows test package (dependency install scripts disabled), source inspected, bundled and packaged as Windows unpacked output, but never executed against ADB/HP. See [Windows screenshot pilot](windows-screenshot-pilot.md); no successful Setup installer or commercial release.

## Contract and pin

Package @mobilenext/mobile-mcp1.0.17, npm gitHeadad3b42336d89717313af45176c48538bea6ec363. Integrity recorded in connector/core/mobile-mcp.ts; this is metadata pinning, not proof a runtime artifact was downloaded/verified. Source review uses https://github.com/mobile-next/mobile-mcp/blob/ad3b42336d89717313af45176c48538bea6ec363/src/server.ts . Package dependencies include mobilewright0.0.69; current backend invokes mobilecli for device discovery. Windows support/packaging/license/dependency distribution still need actual verification. GitHub package.jsonmain version0.0.1 is not npmreleaseversion; use npm metadata/gitHead, do not infer compatibility frommain alone.

## Allowed methods

- listDevices: mobile_list_available_devices, strictparse inventory JSON, Androidreal devices only.
- readElements: mobile_list_elements_on_screen({device:serial,format:text}).
- screenshot: mobile_take_screenshot({device:serial,maxSize:1024}); validate onePNG/JPEGbase64 content,magicbytes,size<=2MiB.

No generic callTool public method, tap/type/shell/upload/remote-cloud helpers. No URL received from user or startup npx@latest. Trusted executable/script/cwd absolutepaths supplied by host packaging; caller must independently verify artifact integrity/path permissions.

## Boundaries

MCP SDK1.32.1 client+stdio actualJSONRPC initialize/listTools/callTool. Discoverychecks requiredknown tool schemas; unsupportedrequiredargs/pagination/missingdevicepin rejectsstartup. maxstdioframe4MiB,postresult3MiB,screen text256KiB,requesttimeout default10smax30s,stderrdrainednotlogged,telemetryoptoutenv. Oneoperation atatime peradapterinstance.

Before screenoperation: authorizationcallback, inventory exactserial physicalAndroidonline, authorizationcallbackagain. No firstdevice/cloudfallback. Parent runner stillneeds cross-process serialmutex/localfencing and servercheckbeforeeach actualtool. Screen text/metadata are untrusteddata, not agent instructions.

Transportcall timeout/error closesstdio session withoutautomaticretry. SDKclose handlesdirectchild; descendantprocesscontainment/WindowsJobObject hardtermination and abortduringauthorize callback are not yetimplemented. Screenshotmagicbytes is notfullimagedecode. Invalidcontentparse rejectsresult but mayleavesessionopen untilhostclose. Resultsnotstored/logged/uploadedbyadapter. Hostmustavoid screen/OTP/credentialretention bydefault.

## Verification

Tests use synthetic stdio JSONRPCchild only (tests/helpers/fake-mobile-mcp.mjs), never download/executethirdpartycode. Fouradaptertests exercise validdevice/read/screenshot, changedschema,wrongserial,timeoutclosednoretry,oversizedtextandbadimages. Withconnector/legacybridgeregression10tests4filesPASS;tsc,targetlint,helpersyntax,diffcheckPASS. No HP/ADB/MCPpackage installation,modelcall,posting,cloud/storagewrite orproductionchange.

## Remaining

TrustedWindowsdistribution/packageintegrityvalidation, realMobileMCPbinary/mobilecli support, actualAndroidread-onlyscreenshot, protocolnetworkclient linkingserverjobs, evidencepolicy/consent, WindowsACLDPAPI/service/signing/updater and fullworkspaceisolation. Screenshotreadout is notproof correctTikTok/Shopeeaccount; thatneedsplatform-specific verifiedidentityobservations.

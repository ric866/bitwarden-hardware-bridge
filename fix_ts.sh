sed -i -e 's/pkBytes, { name/pkBytes.buffer as ArrayBuffer, { name/g' /workspace/webapp/src/bitwarden.ts
sed -i -e 's/await decryptString(fName, itemSymKey)/await decryptString(fName, itemSymKey as ArrayBuffer)/g' /workspace/webapp/src/bitwarden.ts
sed -i -e 's/await decryptString(fValue, itemSymKey)/await decryptString(fValue, itemSymKey as ArrayBuffer)/g' /workspace/webapp/src/bitwarden.ts
sed -i -e 's/orgSymKeyBytes = await decryptRsaBuffer/orgSymKeyBytes = await decryptRsaBuffer/g' /workspace/webapp/src/bitwarden.ts
sed -i -e 's/orgKeys\[orgId\] = orgSymKeyBytes;/orgKeys[orgId] = orgSymKeyBytes.buffer as ArrayBuffer;/g' /workspace/webapp/src/bitwarden.ts

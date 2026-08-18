sed -i '276,285d' /workspace/webapp/src/bitwarden.ts
sed -i -e 's/if (fName.includes('\''|'\'')) fName = await decryptString(fName, symKey);/if (fName.includes('\''|'\'')) fName = await decryptString(fName, itemSymKey);/g' /workspace/webapp/src/bitwarden.ts
sed -i -e 's/if (fValue.includes('\''|'\'')) fValue = await decryptString(fValue, symKey);/if (fValue.includes('\''|'\'')) fValue = await decryptString(fValue, itemSymKey);/g' /workspace/webapp/src/bitwarden.ts

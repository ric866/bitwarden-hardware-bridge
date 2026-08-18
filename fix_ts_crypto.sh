sed -i -e 's/ctBytes as any/ctBytes.buffer as ArrayBuffer/g' /workspace/webapp/src/crypto.ts
sed -i -e 's/ctBytes$/ctBytes.buffer as ArrayBuffer/g' /workspace/webapp/src/crypto.ts

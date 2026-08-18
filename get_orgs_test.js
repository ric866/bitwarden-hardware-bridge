const syncData = {
  profile: {
    organizations: [
      { id: "123", key: "encrypted_key_here" }
    ]
  }
};
const orgs = syncData.profile?.organizations || syncData.organizations || [];
console.log(orgs);

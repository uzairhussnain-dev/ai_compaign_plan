// TEST | WF-99 Failing Child: throws an error full of fake secrets.
// FAKE_SECRETS_PLACEHOLDER
throw new Error(
  `Simulated failure for the WF-99 test. key=${FAKE.googleKey} Authorization: Bearer ${FAKE.bearer} ` +
    `token ${FAKE.googleToken} meta ${FAKE.metaToken} password=${FAKE.password} sig ${FAKE.hex} ` +
    `contact ${FAKE.email} ${FAKE.phone}`,
);

// Shared by the failing child and the checker: obviously fake secrets, assembled at
// runtime so the repository never contains a string that looks like a real key.
const fake = (head, n) => head + 'FAKE0TEST'.repeat(8).slice(0, n);
const FAKE = {
  googleKey: fake('AI' + 'za', 35),
  googleToken: fake('ya' + '29.', 40),
  metaToken: fake('E' + 'AA', 40),
  bearer: fake('tok', 30),
  password: 'hunter2-' + 'not-real',
  hex: 'ab'.repeat(20),
  email: 'someone' + '@' + 'example.com',
  phone: '+92' + '3001234567',
};

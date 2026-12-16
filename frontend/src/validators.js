export const passwordRules = [
  { id: "len", label: "8 to 64 characters", test: (p) => p.length >= 8 && p.length <= 64 },
  { id: "upper", label: "One uppercase letter", test: (p) => /[A-Z]/.test(p) },
  { id: "lower", label: "One lowercase letter", test: (p) => /[a-z]/.test(p) },
  { id: "digit", label: "One number", test: (p) => /\d/.test(p) },
  { id: "special", label: "One special character", test: (p) => /[^A-Za-z0-9\s]/.test(p) },
  { id: "space", label: "No spaces", test: (p) => !/\s/.test(p) },
];

const emailRe = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

export const validateEmail = (v) => {
  v = v.trim();
  if (!v) return "Email is required";
  if (v.length > 254 || !emailRe.test(v)) return "Enter a valid email address";
};

export const validateName = (v) => {
  v = v.trim().replace(/\s+/g, " ");
  if (!v) return "Full name is required";
  if (v.length < 2) return "Name must be at least 2 characters";
  if (!/^[A-Za-z][A-Za-z .'-]{1,49}$/.test(v)) return "Use letters, spaces, . ' - only (max 50)";
};

export const validatePassword = (v) => {
  if (!v) return "Password is required";
  if (!passwordRules.every((r) => r.test(v))) return "Password doesn't meet all the requirements";
};

export const validateLogin = (f) => {
  const e = {};
  const em = validateEmail(f.email);
  if (em) e.email = em;
  if (!f.password) e.password = "Password is required";
  return e;
};

export const validateRegister = (f) => {
  const e = {};
  const n = validateName(f.full_name), em = validateEmail(f.email), p = validatePassword(f.password);
  if (n) e.full_name = n;
  if (em) e.email = em;
  if (p) e.password = p;
  if (!f.confirm) e.confirm = "Please confirm your password";
  else if (f.confirm !== f.password) e.confirm = "Passwords do not match";
  if (!f.terms) e.terms = "You must accept the usage policy";
  return e;
};

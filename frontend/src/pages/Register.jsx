import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Lock, Mail, User, AlertCircle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import toast from "react-hot-toast";
import AuthLayout from "../components/AuthLayout";
import { Button, Field, PasswordChecklist } from "../components/ui";
import { useAuth } from "../AuthContext";
import { errMsg } from "../api";
import { validateRegister } from "../validators";

export default function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ full_name: "", email: "", password: "", confirm: "", terms: false });
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [serverErrors, setServerErrors] = useState({});
  const errors = { ...validateRegister(form), ...serverErrors };
  const show = (k) => (touched[k] || submitted) && errors[k];

  const submit = async (e) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(validateRegister(form)).length) return;
    setLoading(true);
    try {
      await register({ full_name: form.full_name.trim(), email: form.email.trim(), password: form.password });
      toast.success("Account created. Welcome aboard!");
      nav("/", { replace: true });
    } catch (err) {
      const msg = errMsg(err);
      if (err.response?.status === 409) setServerErrors({ email: msg });
      else toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const bind = (name) => ({
    name,
    value: form[name],
    onChange: (e) => { setServerErrors({}); setForm({ ...form, [name]: e.target.value }); },
    onBlur: () => setTouched((t) => ({ ...t, [name]: true })),
    error: show(name),
  });

  return (
    <AuthLayout title="Create your account" subtitle="Set up access to the Vertex Connect recorder."
      footer={<>Already registered? <Link to="/login" className="font-bold text-indigo-300 hover:text-indigo-200">Sign in</Link></>}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field label="Full name" icon={User} autoComplete="name" placeholder="Priya Sharma" {...bind("full_name")} />
        <Field label="Work email" icon={Mail} type="email" autoComplete="email" placeholder="you@vertexconnect.com" {...bind("email")} />
        <Field label="Password" icon={Lock} type="password" autoComplete="new-password" placeholder="Create a strong password" {...bind("password")} />
        <AnimatePresence initial={false}>
          {(form.password || touched.password) && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
              <PasswordChecklist value={form.password} />
            </motion.div>
          )}
        </AnimatePresence>
        <Field label="Confirm password" icon={Lock} type="password" autoComplete="new-password" placeholder="Repeat your password" {...bind("confirm")} />
        <div>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-300">
            <input type="checkbox" checked={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.checked })}
              onBlur={() => setTouched((t) => ({ ...t, terms: true }))} className="mt-0.5 h-4 w-4 accent-indigo-500" />
            I will only record content I'm allowed to capture and share.
          </label>
          {show("terms") && <p role="alert" className="flex items-center gap-1 pt-1.5 text-xs font-medium text-rose-300"><AlertCircle size={12} />{errors.terms}</p>}
        </div>
        <Button type="submit" loading={loading} className="w-full">{loading ? "Creating account" : "Create account"}</Button>
      </form>
    </AuthLayout>
  );
}

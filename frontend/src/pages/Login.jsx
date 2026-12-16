import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Lock, Mail, AlertCircle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import toast from "react-hot-toast";
import AuthLayout from "../components/AuthLayout";
import { Button, Field } from "../components/ui";
import { useAuth } from "../AuthContext";
import { errMsg } from "../api";
import { validateLogin } from "../validators";

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ email: "", password: "" });
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState("");
  const errors = validateLogin(form);
  const show = (k) => (touched[k] || submitted) && errors[k];

  const submit = async (e) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length) return;
    setLoading(true);
    try {
      await login(form.email.trim(), form.password);
      toast.success("Welcome back!");
      nav("/", { replace: true });
    } catch (err) {
      setServerError(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  const bind = (name) => ({
    name,
    value: form[name],
    onChange: (e) => { setServerError(""); setForm({ ...form, [name]: e.target.value }); },
    onBlur: () => setTouched((t) => ({ ...t, [name]: true })),
    error: show(name),
  });

  return (
    <AuthLayout title="Sign in" subtitle="Enter your details to open your recorder."
      footer={<>New to Vertex Connect? <Link to="/register" className="font-bold text-indigo-300 hover:text-indigo-200">Create an account</Link></>}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <AnimatePresence>
          {serverError && (
            <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: [0, -8, 8, -4, 4, 0] }} exit={{ opacity: 0 }}
              className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200">
              <AlertCircle size={16} className="mt-0.5 shrink-0" /> {serverError}
            </motion.div>
          )}
        </AnimatePresence>
        <Field label="Work email" icon={Mail} type="email" autoComplete="email" placeholder="you@vertexconnect.com" {...bind("email")} />
        <Field label="Password" icon={Lock} type="password" autoComplete="current-password" placeholder="Your password" {...bind("password")} />
        <Button type="submit" loading={loading} className="w-full">{loading ? "Signing in" : "Sign in"}</Button>
      </form>
    </AuthLayout>
  );
}

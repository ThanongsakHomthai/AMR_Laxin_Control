export function isAdmin(user) {
  if (!user) return false;
  if (user.role) return user.role === "admin";
  return String(user.username || "").trim().toLowerCase() !== "user";
}

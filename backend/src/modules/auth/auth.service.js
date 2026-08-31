import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";

const users = [
  {
    username: env.demoUser,
    passwordHash: bcrypt.hashSync(env.demoPassword, 8),
  },
];

export async function login(username, password) {
  const user = users.find((item) => item.username === username);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    const error = new Error("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
    error.status = 401;
    throw error;
  }

  const token = jwt.sign({ username: user.username }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });

  return { token, user: { username: user.username } };
}

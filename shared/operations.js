export const OPERATION_TYPES = [
  { code: "O0", label: "เคลื่อนที่ไปจุด" },
  { code: "O1", label: "โหลดของ (ต้อง docking)" },
  { code: "O2", label: "วางของ (ต้อง docking)" },
  { code: "O3", label: "ชาร์จแบต" },
  { code: "O5", label: "Docking (รุ่นลูกกลิ้ง)" },
  { code: "O10", label: "โหลดที่สูง (stacker)" },
  { code: "O11", label: "วางของที่สูง (forklift)" },
  { code: "O12", label: "โหลดตรง ๆ ไม่ docking" },
  { code: "O13", label: "วางของตรง ๆ ไม่ docking" },
];

export const OPERATION_CODES = OPERATION_TYPES.map((item) => item.code);

export function getOperation(code) {
  return OPERATION_TYPES.find((item) => item.code === code) || null;
}

export type RoomFileSummary = {
  id: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
  read_by: "text" | "vision";
};

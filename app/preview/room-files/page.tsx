import { notFound } from "next/navigation";
import { RoomFiles } from "@/components/room-files";

// Dev-only harness: the real Room files section (not preview mode), so e2e can stub its network calls.
export default function RoomFilesPreview() {
  if (process.env.NODE_ENV === "production") notFound();
  return <main><RoomFiles roomId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" disabled={false} /></main>;
}

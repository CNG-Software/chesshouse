import type { Metadata } from "next";
import { PlayView } from "@/components/play/play-view";

export const metadata: Metadata = { title: "Table · Chesshouse" };

export default async function PlayPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return <PlayView gameId={id} />;
}

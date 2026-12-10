import { CardsSkeleton, PageHeaderSkeleton } from "../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat halaman…"
      header={<PageHeaderSkeleton actions={1} description />}
    />
  );
}

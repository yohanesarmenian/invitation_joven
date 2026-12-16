import {
  CardsSkeleton,
  PageHeaderSkeleton,
} from "../../../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat template pesan…"
      header={<PageHeaderSkeleton description />}
    />
  );
}

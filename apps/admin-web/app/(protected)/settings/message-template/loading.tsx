import {
  CardsSkeleton,
  PageHeaderSkeleton,
} from "../../../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat templat pesan…"
      header={<PageHeaderSkeleton description />}
    />
  );
}

import {
  CardsSkeleton,
  PageHeaderSkeleton,
} from "../../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat materi acara…"
      header={<PageHeaderSkeleton description />}
    />
  );
}

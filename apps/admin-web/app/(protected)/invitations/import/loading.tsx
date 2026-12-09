import {
  CardsSkeleton,
  PageHeaderSkeleton,
} from "../../../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat impor undangan…"
      header={<PageHeaderSkeleton description />}
      cards={[64, 34]}
    />
  );
}

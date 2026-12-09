import {
  CardsSkeleton,
  PageHeaderSkeleton,
} from "../../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat laporan…"
      header={<PageHeaderSkeleton />}
      cards={[24, 72]}
    />
  );
}

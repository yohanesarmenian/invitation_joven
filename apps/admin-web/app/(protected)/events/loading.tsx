import {
  CardsSkeleton,
  PageHeaderSkeleton,
} from "../../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat acara…"
      header={<PageHeaderSkeleton description />}
      cards={[24, 96]}
    />
  );
}

import {
  CardsSkeleton,
  PageHeaderSkeleton,
} from "../../../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat acara pernikahan…"
      header={<PageHeaderSkeleton eyebrow description />}
      cards={[96]}
    />
  );
}

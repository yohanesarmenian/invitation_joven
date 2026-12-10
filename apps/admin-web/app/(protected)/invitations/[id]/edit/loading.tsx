import {
  CardsSkeleton,
  PageHeaderSkeleton,
} from "../../../../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat formulir undangan…"
      header={<PageHeaderSkeleton description />}
      cards={[96]}
    />
  );
}

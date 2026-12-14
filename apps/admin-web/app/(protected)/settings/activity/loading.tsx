import {
  ListSkeleton,
  PageHeaderSkeleton,
} from "../../../../components/skeletons";

export default function Loading() {
  return (
    <ListSkeleton
      label="Memuat aktivitas…"
      filters={false}
      header={<PageHeaderSkeleton description />}
    />
  );
}

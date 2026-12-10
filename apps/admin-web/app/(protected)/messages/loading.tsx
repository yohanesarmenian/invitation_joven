import {
  ListSkeleton,
  PageHeaderSkeleton,
} from "../../../components/skeletons";

export default function Loading() {
  return (
    <ListSkeleton
      label="Memuat ucapan…"
      header={<PageHeaderSkeleton description />}
    />
  );
}

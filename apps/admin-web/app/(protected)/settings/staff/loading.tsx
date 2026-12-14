import {
  CardsSkeleton,
  PageHeaderSkeleton,
} from "../../../../components/skeletons";

export default function Loading() {
  return (
    <CardsSkeleton
      label="Memuat akun staf…"
      header={<PageHeaderSkeleton description />}
    />
  );
}

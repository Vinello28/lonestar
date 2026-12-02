<script lang="ts">
  interface Props {
    size?: number;
    className?: string;
  }

  let { size = 44, className = '' }: Props = $props();
</script>

<img
  src="./logo.jpg"
  alt="LoneStar Cowboy Panda Logo"
  width={size}
  height={size}
  class={`cowboy-panda-logo ${className}`.trim()}
  decoding="async"
/>

<style>
  .cowboy-panda-logo {
    display: block;
    object-fit: cover;
    border-radius: 22%;
    background: #ffffff;
    border: 1.5px solid var(--border-strong);
  }
</style>
